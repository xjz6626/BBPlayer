package expo.modules.orpheus.youtube

import kotlinx.serialization.json.Json
import okhttp3.OkHttpClient
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

class YouTubeRepositoryTest {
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
        client.newCall(okhttp3.Request.Builder().url(audio.url).header("Range", "bytes=0-4095").build())
            .execute().use { response ->
                assertTrue(response.isSuccessful)
                assertTrue(response.header("Content-Type").orEmpty().startsWith("audio/"))
                assertEquals(256, response.body!!.source().readByteArray(256).size)
            }
    }
}
