package expo.modules.orpheus.youtube

import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

class YouTubeRepositoryTest {
    @Test
    fun contentLengthPrefersExtractorThenDecodedClenAndRejectsInvalidLengths() {
        val url = "https://cdn.googlevideo.com/videoplayback?clen=%31%32%33"
        assertEquals(456L, resolveContentLength(url, 456))
        assertEquals(123L, resolveContentLength(url))
        assertEquals(123L, resolveContentLength(url, -1))
        for (value in listOf("", "-1", "0", "NaN", "9223372036854775808")) {
            assertEquals(-1L, resolveContentLength("https://cdn.googlevideo.com/audio?clen=$value"))
        }
        assertEquals(-1L, resolveContentLength("https://cdn.googlevideo.com/audio"))
        assertEquals(-1L, resolveContentLength("invalid URI"))
    }

    @Test
    fun webClientsUseCompleteBrowserHeaders() {
        for (client in listOf("WEB", "WEB_REMIX", "MWEB", "TVHTML5", "TVHTML5_SIMPLY_EMBEDDED_PLAYER", "")) {
            val headers = resolvePlaybackHeaders("https://cdn.googlevideo.com/audio?c=$client")
            assertTrue(headers.getValue("User-Agent").contains("Chrome/"))
            assertEquals("https://www.youtube.com", headers["Origin"])
            assertEquals("https://www.youtube.com/", headers["Referer"])
        }
    }

    @Test
    fun mobileClientsUseMatchingUserAgentWithoutBrowserHeaders() {
        for ((client, expected) in listOf("ANDROID" to "com.google.android.youtube/",
            "ANDROID_VR" to "com.google.android.apps.youtube.vr.oculus/", "IOS" to "com.google.ios.youtube/")) {
            val headers = resolvePlaybackHeaders("https://cdn.googlevideo.com/audio?c=$client")
            assertTrue(headers.getValue("User-Agent").startsWith(expected))
            assertFalse(headers.containsKey("Origin"))
            assertFalse(headers.containsKey("Referer"))
        }
    }

    @Test
    fun capturedClientUserAgentTakesPrecedenceAndEmptyOrIncompleteAgentFallsBack() {
        for (client in listOf("WEB", "ANDROID", "ANDROID_VR", "IOS")) {
            val url = "https://cdn.googlevideo.com/audio?c=$client"
            assertEquals("actual-extractor-agent", resolvePlaybackHeaders(url, "actual-extractor-agent")["User-Agent"])
            for (agent in listOf(null, "", "  ", "Mozilla/5.0")) {
                assertNotEquals("Mozilla/5.0", resolvePlaybackHeaders(url, agent)["User-Agent"])
            }
        }
    }

    @Test
    fun mobilePlaybackReplacesOldBrowserHeadersCaseInsensitively() {
        val headers = mergePlaybackHeaders(mapOf("user-agent" to "old", "ORIGIN" to "old",
            "referer" to "old", "X-Test" to "kept"), mapOf("User-Agent" to "mobile"))
        assertEquals(mapOf("User-Agent" to "mobile", "X-Test" to "kept"), headers)
    }

    @Test
    fun rejectsInvalidVideoIds() {
        listOf("", "short", "../MTXs3LIAE24", "MTXs3LIAE24?x=1").forEach { id ->
            assertThrows(IllegalArgumentException::class.java) { YouTubeRepository.resolveAudio(id) }
        }
    }

    @Test
    fun rejectsEmptyOrOversizedQueries() {
        listOf("  ", "a".repeat(201)).forEach { query ->
            assertThrows(IllegalArgumentException::class.java) { YouTubeRepository.searchMusic(query, null) }
        }
    }

    @Test
    fun rejectsContinuationFromAnotherSearchOrHost() {
        val token = """{"query":"初音ミク","url":"https://example.com/","id":null,"ids":null,"cookies":null,"body":null}"""
        assertThrows(IllegalArgumentException::class.java) { YouTubeRepository.searchMusic("重音テト", token) }
        assertThrows(IllegalArgumentException::class.java) { YouTubeRepository.searchMusic("初音ミク", token) }
    }

    /** Opt-in live check: real music search, next page, signed URL and readable audio bytes. */
    @Test
    fun publicMusicPlayback() {
        assumeTrue(System.getenv("BBPLAYER_TEST_YOUTUBE_NETWORK") == "1")
        val query = "DECO*27 ラビットホール"
        val page = Json.decodeFromString<YouTubeSearchPage>(YouTubeRepository.searchMusic(query, null))
        assertTrue(page.items.isNotEmpty())
        page.continuation?.let {
            val next = Json.decodeFromString<YouTubeSearchPage>(YouTubeRepository.searchMusic(query, it))
            assertTrue(next.items.isNotEmpty())
        }
        val audio = YouTubeRepository.resolveAudio(page.items.first().videoId)
        assertTrue(audio.bandwidth > 0)
        assertEquals(audio, YouTubeRepository.resolveAudio(page.items.first().videoId))
        val client = OkHttpClient.Builder().callTimeout(20, java.util.concurrent.TimeUnit.SECONDS).build()
        val request = okhttp3.Request.Builder().url(audio.url).header("Range", "bytes=0-4095")
        audio.headers.forEach { (name, value) -> request.header(name, value) }
        client.newCall(request.build())
            .execute().use { response ->
                assertTrue(response.isSuccessful)
                assertTrue(response.header("Content-Type").orEmpty().startsWith("audio/"))
                assertEquals(256, response.body!!.source().readByteArray(256).size)
            }
    }
}
