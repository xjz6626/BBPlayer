package expo.modules.orpheus.youtube

import java.io.File
import java.io.IOException
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

class YouTubeMusicClientTest {
    @Test
    fun signedAuthorizationIsBoundToExactOrigin() {
        val cookie = "OTHER=one; SAPISID=example-session"
        assertEquals("SAPISIDHASH 1700000000_4e782ee9eeef44c78798a0fbf6f21f79ca652412",
            YouTubeMusicClient.authorization(cookie, "https://music.youtube.com", 1700000000))
        assertNotEquals(YouTubeMusicClient.authorization(cookie, "https://music.youtube.com", 1700000000),
            YouTubeMusicClient.authorization(cookie, "https://www.youtube.com", 1700000000))
        assertEquals("value=with=equals", YouTubeMusicClient.cookieValue("a=1; SAPISID=value=with=equals", "SAPISID"))
    }

    @Test
    fun privateQueriesAndMutationsRequireLogin() {
        listOf("account/account_menu", "like/like", "like/removelike", "browse/edit_playlist").forEach { endpoint ->
            assertThrows(IOException::class.java) { YouTubeMusicClient.request(null, endpoint, buildJsonObject {}) }
        }
        assertThrows(IOException::class.java) {
            YouTubeMusicClient.request(null, "browse", buildJsonObject { put("browseId", "VLLM") })
        }
    }

    @Test
    fun rejectsOtherOriginsAndInvalidSessionFiles() {
        assertThrows(IllegalArgumentException::class.java) {
            YouTubeMusicClient.request(null, "https://example.com/", buildJsonObject {})
        }
        assertThrows(IOException::class.java) { YouTubeMusicClient.importBrowserSession("not-json") }
        assertThrows(IOException::class.java) { YouTubeMusicClient.authorization("VISITOR=guest", "https://music.youtube.com") }
    }

    @Test
    fun publicHomeBrowse() {
        assumeTrue(System.getenv("BBPLAYER_TEST_YOUTUBE_NETWORK") == "1")
        val response = YouTubeMusicClient.request(null, "browse", buildJsonObject { put("browseId", "FEmusic_home") })
        assertTrue(response.containsKey("contents"))
        System.getenv("BBPLAYER_YOUTUBE_PUBLIC_FIXTURE")?.let { File(it).writeText(response.toString()) }
    }

    @Test
    fun rejectsFailedMutationsAndExpiredSessionsWithoutExposingResponseData() {
        listOf(
            """{"status":"STATUS_FAILED","privateData":"sensitive"}""",
            """{"alerts":[{"alertRenderer":{"type":"ERROR"}}]}""",
            """{"responseContext":{"mainAppWebResponseContext":{"loggedOut":true}}}""",
        ).forEach { input ->
            val result = YouTubeMusicClient.json.parseToJsonElement(input).jsonObject
            val error = assertThrows(IOException::class.java) { YouTubeMusicClient.validateResponse(result, true) }
            assertFalse(error.message.orEmpty().contains("sensitive"))
        }
        val success = buildJsonObject { put("status", "STATUS_SUCCEEDED") }
        assertEquals(success, YouTubeMusicClient.validateResponse(success, true))
    }
}
