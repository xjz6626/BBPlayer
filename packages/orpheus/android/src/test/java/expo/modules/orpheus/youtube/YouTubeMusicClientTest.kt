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
    fun publicQueriesAreExplicitlyAllowlisted() {
        listOf("search", "next").forEach { endpoint ->
            assertTrue(YouTubeMusicClient.isPublicRequest(endpoint, buildJsonObject {}, false))
            assertFalse(YouTubeMusicClient.isPublicRequest(endpoint, buildJsonObject {}, true))
        }
        listOf("FEmusic_home", "FEmusic_explore", "FEmusic_new_releases", "UC123", "MPREb_123", "VLPL123").forEach { id ->
            val payload = buildJsonObject { put("browseId", id) }
            assertTrue(id, YouTubeMusicClient.isPublicRequest("browse", payload, false))
            assertFalse(YouTubeMusicClient.isPublicRequest("browse", payload, true))
        }
        assertTrue(YouTubeMusicClient.isPublicRequest("browse", buildJsonObject { put("continuation", "next-page") }, false))
        assertFalse(YouTubeMusicClient.isPublicRequest("browse", buildJsonObject {}, false))
        assertFalse(YouTubeMusicClient.isPublicRequest("browse", buildJsonObject { put("continuation", "") }, false))
        assertFalse(YouTubeMusicClient.isPublicRequest("browse", buildJsonObject { put("browseId", JsonNull); put("continuation", "token") }, false))
    }

    @Test
    fun privateBrowseIdsCannotBeMadePublicWithContinuation() {
        listOf("VLLM", "FEmusic_liked_playlists", "FEmusic_liked_videos", "FEmusic_library_corpus_artists", "FEmusic_library_playlists", "FEsubscriptions", "unexpected").forEach { id ->
            listOf(false, true).forEach { withContinuation ->
                val payload = buildJsonObject {
                    put("browseId", id)
                    if (withContinuation) put("continuation", "token")
                }
                assertFalse(id, YouTubeMusicClient.isPublicRequest("browse", payload, false))
                assertThrows(IOException::class.java) { YouTubeMusicClient.request(null, "browse", payload) }
            }
        }
        listOf("account/account_menu", "like/like", "like/removelike", "subscription/subscribe", "subscription/unsubscribe", "browse/edit_playlist").forEach { endpoint ->
            val payload = buildJsonObject { put("continuation", "token") }
            assertFalse(YouTubeMusicClient.isPublicRequest(endpoint, payload, false))
            assertThrows(IOException::class.java) { YouTubeMusicClient.request(null, endpoint, payload) }
        }
    }

    @Test
    fun subscriptionsArePrivateAndRestrictedToMainSiteBrowse() {
        listOf(buildJsonObject { put("browseId", "FEsubscriptions") }, buildJsonObject { put("continuation", "token") }).forEach { payload ->
            assertFalse(YouTubeMusicClient.isPublicRequest("browse", payload, true))
            assertThrows(IOException::class.java) { YouTubeMusicClient.request(null, "browse", payload, true) }
        }
        listOf("next", "search", "like/like", "browse").forEach { endpoint ->
            assertThrows(IllegalArgumentException::class.java) {
                YouTubeMusicClient.request(null, endpoint, buildJsonObject { put("browseId", "FEmusic_home"); put("continuation", "token") }, true)
            }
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
