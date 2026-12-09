package expo.modules.orpheus.youtube

import java.io.File
import java.io.IOException
import kotlinx.serialization.json.*
import org.junit.Assert.*
import org.junit.Assume.assumeTrue
import org.junit.Test

class YouTubeMusicClientTest {
    @Test
    fun mergeResponseCookiesRotatesAndAppendsInOrder() {
        assertEquals(
            "SAPISID=keep; __Secure-1PSIDTS=new=value; SIDCC=new; YSC=added",
            mergeResponseCookies(
                "SAPISID=keep; __Secure-1PSIDTS=old; SIDCC=old",
                listOf("SIDCC=new; Path=/; Secure", "__Secure-1PSIDTS=new=value; HttpOnly", "YSC=added; Path=/"),
            ),
        )
    }

    @Test
    fun mergeResponseCookiesKeepsCoreCookiesWhenResponseDeletesThem() {
        assertEquals(
            "SAPISID=keep; __Secure-3PAPISID=keep; SIDCC=keep; YSC=added",
            mergeResponseCookies(
                "SAPISID=keep; __Secure-3PAPISID=keep; SIDCC=keep",
                listOf("SAPISID=clear; max-age = 0", "__Secure-3PAPISID=; Path=/", "SIDCC=deleted", "YSC=added"),
            ),
        )
    }

    @Test
    fun mergeResponseCookiesReturnsNullWhenValuesAreUnchanged() {
        val cookie = "SAPISID=keep; SIDCC=same"
        assertNull(mergeResponseCookies(cookie, emptyList()))
        assertNull(mergeResponseCookies(cookie, listOf("SIDCC=same; Secure", "SAPISID=; Max-Age=0")))
        assertNull(mergeResponseCookies(cookie, listOf("SIDCC=new", "SIDCC=same")))
    }

    @Test
    fun virtualRoutesAlwaysUsePublicClientPlansAndBodyContinuations() {
        val session = YouTubeSession("SAPISID=example", "visitor", "2", "delegated", "custom")
        listOf("web/next", "lyrics/next", "lyrics/browse").forEach { endpoint ->
            listOf(null, session).forEach { account ->
                val plan = buildRequestPlan(account, endpoint, false, "20261203")
                val web = endpoint == "web/next"
                assertEquals(if (web) "https://www.youtube.com" else "https://music.youtube.com", plan.origin)
                assertEquals(endpoint.substringAfter('/'), plan.apiPath)
                assertEquals(if (web) "WEB" else "ANDROID_MUSIC", plan.clientName)
                assertEquals(if (web) "2.20261203.01.00" else "7.29.52", plan.clientVersion)
                assertEquals(if (web) "1" else "21", plan.clientNameHeader)
                assertEquals(if (web) "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"
                    else "com.google.android.apps.youtube.music/7.29.52 (Linux; U; Android 14)", plan.userAgent)
                assertFalse(plan.authenticated)
                assertFalse(plan.appendContinuationQuery)
                assertTrue(YouTubeMusicClient.isPublicRequest(endpoint, buildJsonObject {}, false))
                assertFalse(YouTubeMusicClient.isPublicRequest(endpoint, buildJsonObject {}, true))
            }
        }
    }

    @Test
    fun virtualRoutePayloadsAreStrictlyValidatedBeforeNetworkWithOrWithoutSession() {
        val video = buildJsonObject { put("videoId", "MTXs3LIAE24") }
        val continuation = buildJsonObject { put("continuation", "next-token") }
        val lyrics = buildJsonObject { put("browseId", "MPLYt_lyrics") }
        YouTubeMusicClient.validatePayload("web/next", video, false)
        YouTubeMusicClient.validatePayload("web/next", continuation, false)
        YouTubeMusicClient.validatePayload("web/next", buildJsonObject { put("continuation", "x".repeat(49_999)) }, false)
        YouTubeMusicClient.validatePayload("lyrics/next", video, false)
        YouTubeMusicClient.validatePayload("lyrics/browse", lyrics, false)
        listOf("web/next", "lyrics/next", "lyrics/browse").forEach { endpoint ->
            val invalid = listOf(buildJsonObject {}, buildJsonObject { put("videoId", "") }, buildJsonObject { put("videoId", "short") },
                buildJsonObject { put("videoId", "1234567890!") }, buildJsonObject { put("videoId", JsonNull) },
                buildJsonObject { put("videoId", 12345678901L) },
                buildJsonObject { put("continuation", " ") }, buildJsonObject { put("continuation", "x".repeat(50_000)) },
                buildJsonObject { put("browseId", "VLLM") }, buildJsonObject { put("browseId", "FEsubscriptions") }, buildJsonObject { put("browseId", JsonNull) },
                buildJsonObject { put("browseId", 123) }, buildJsonObject { putJsonObject("browseId") {} },
                buildJsonObject { putJsonArray("continuation") { add("token") } })
            listOf(null, YouTubeSession("SAPISID=example")).forEach { account ->
                invalid.forEach { payload ->
                    assertThrows(IllegalArgumentException::class.java) { YouTubeMusicClient.request(account, endpoint, payload) }
                    assertThrows(IllegalArgumentException::class.java) { YouTubeMusicClient.requestRawJson(account, endpoint, payload) }
                }
                assertThrows(IllegalArgumentException::class.java) {
                    YouTubeMusicClient.request(account, endpoint, if (endpoint == "lyrics/browse") lyrics else video, true)
                }
            }
        }
        assertThrows(IllegalArgumentException::class.java) { YouTubeMusicClient.validatePayload("lyrics/next", continuation, false) }
        listOf("", "MPLY", "MPLYT_wrong", "UC123", "MPRE_123", "VLPL123").forEach { id ->
            assertThrows(IllegalArgumentException::class.java) {
                YouTubeMusicClient.validatePayload("lyrics/browse", buildJsonObject { put("browseId", id) }, false)
            }
        }
    }

    @Test
    fun playerAlwaysUsesUnauthenticatedWebMetadataEvenWithASession() {
        val session = YouTubeSession("SAPISID=example", "visitor", "2", "delegated", "custom-version")
        listOf(null, session).forEach {
            val plan = buildRequestPlan(it, "player", false, "20261203")
            assertEquals("https://www.youtube.com", plan.origin)
            assertEquals("WEB", plan.clientName)
            assertEquals("2.20261203.01.00", plan.clientVersion)
            assertEquals("1", plan.clientNameHeader)
            assertEquals("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", plan.userAgent)
            assertEquals("player", plan.apiPath)
            assertTrue(plan.appendContinuationQuery)
            assertFalse(plan.authenticated)
            val loggedOut = """{"responseContext":{"mainAppWebResponseContext":{"loggedOut":true}}}"""
            assertSame(loggedOut, YouTubeMusicClient.validateRawResponse(loggedOut, plan.authenticated))
        }
    }

    @Test
    fun subscriptionsRetainAuthenticatedWebPlan() {
        val session = YouTubeSession("SAPISID=example", clientVersion = "remix-version")
        // FEsubscriptions and its continuations use subscriptions=true.
        val plan = buildRequestPlan(session, "browse", true, "20261203")
        assertEquals(RequestPlan("https://www.youtube.com", "WEB", "2.20261203.01.00", "1", "Mozilla/5.0", true, "browse", true), plan)
    }

    @Test
    fun musicHomeBrowseAndSearchRetainRemixSessionAndVersion() {
        val session = YouTubeSession("SAPISID=example", clientVersion = "remix-version")
        // FEmusic_home is an ordinary browse request, without subscriptions.
        listOf("browse", "search").forEach { endpoint ->
            assertEquals(RequestPlan("https://music.youtube.com", "WEB_REMIX", "remix-version", "67", "Mozilla/5.0", true, endpoint, true),
                buildRequestPlan(session, endpoint, false, "20261203"))
            assertEquals(RequestPlan("https://music.youtube.com", "WEB_REMIX", "1.20261203.01.00", "67", "Mozilla/5.0", false, endpoint, true),
                buildRequestPlan(null, endpoint, false, "20261203"))
        }
        assertEquals("1.20261203.01.00", buildRequestPlan(session.copy(clientVersion = " "), "browse", false, "20261203").clientVersion)
    }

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
        listOf("account/account_menu", "like/like", "like/removelike", "browse/edit_playlist", "playlist/create", "playlist/get_add_to_playlist").forEach { endpoint ->
            assertThrows(IOException::class.java) { YouTubeMusicClient.request(null, endpoint, buildJsonObject {}) }
        }
        assertThrows(IOException::class.java) {
            YouTubeMusicClient.request(null, "browse", buildJsonObject { put("browseId", "VLLM") })
        }
    }

    @Test
    fun publicQueriesAreExplicitlyAllowlisted() {
        listOf("search", "next", "player").forEach { endpoint ->
            assertTrue(YouTubeMusicClient.isPublicRequest(endpoint, buildJsonObject {}, false))
            assertFalse(YouTubeMusicClient.isPublicRequest(endpoint, buildJsonObject {}, true))
        }
        listOf("FEmusic_home", "FEmusic_explore", "FEmusic_new_releases", "UC123", "MPREb_123", "MPLYt_lyrics", "VLPL123").forEach { id ->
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
        listOf("account/account_menu", "like/like", "like/removelike", "subscription/subscribe", "subscription/unsubscribe", "browse/edit_playlist", "playlist/create", "playlist/get_add_to_playlist").forEach { endpoint ->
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

    @Test
    fun rawResponseRetainsOriginalFormattingAndEscapes() {
        val responseText = """ { "contents" : [{"title":"\u521d\u97f3", "url":"https:\/\/music.youtube.com"}], "status" : "STATUS_SUCCEEDED" } """
        assertSame(responseText, YouTubeMusicClient.validateRawResponse(responseText, true))
        assertSame(responseText, YouTubeMusicClient.validateRawResponse(responseText, false))
    }

    @Test
    fun rawResponseRejectsErrorsAndInvalidJsonWithoutExposingPrivateData() {
        listOf(
            """{"error":{"message":"sensitive"}}""",
            """{"status":"STATUS_FAILED","privateData":"sensitive"}""",
            """{"status":"STATUS_ERROR"}""",
            """{"status":"FAILED"}""",
            """{"contents":[{"alertRenderer":{"type":"ERROR"}}]}""",
            """{"responseContext":{"mainAppWebResponseContext":{"loggedOut":true}}}""",
            "not-json", "null", "[]", "42",
        ).forEach { input ->
            val error = assertThrows(IOException::class.java) {
                YouTubeMusicClient.validateRawResponse(input, true)
            }
            assertFalse(error.message.orEmpty().contains("sensitive"))
        }
        val loggedOut = """{"responseContext":{"mainAppWebResponseContext":{"loggedOut":true}}}"""
        assertSame(loggedOut, YouTubeMusicClient.validateRawResponse(loggedOut, false))
    }

    @Test
    fun rawRequestsRetainEndpointAndAuthenticationGuards() {
        assertThrows(IllegalArgumentException::class.java) {
            YouTubeMusicClient.requestRawJson(null, "https://example.com/", buildJsonObject {})
        }
        assertThrows(IOException::class.java) {
            YouTubeMusicClient.requestRawJson(null, "browse", buildJsonObject { put("browseId", "VLLM") })
        }
        assertThrows(IllegalArgumentException::class.java) {
            YouTubeMusicClient.requestRawJson(null, "search", buildJsonObject {}, true)
        }
    }
    @Test
    fun playlistResponsesAreAcceptedAndErrorsAreClassifiedWithoutLeakingMessages() {
        listOf(
            """{"playlistId":"PLcreated"}""",
            """{"contents":[{"playlistAddToOptionRenderer":{"playlistId":"PLmine","containsSelectedVideos":"NONE"}}]}""",
            """{"status":"STATUS_SUCCEEDED","playlistEditResults":[{"playlistEditVideoAddedResultData":{"videoId":"MTXs3LIAE24"}}]}""",
            """{"actions":[{"confirmDialogEndpoint":{"title":"duplicate"}}]}""",
            """{"error":null,"alerts":[{"alertRenderer":{"type":"INFO"}}]}""",
        ).forEach { text -> assertSame(text, YouTubeMusicClient.validateRawResponse(text, true)) }
        val cases = listOf(
            """{"error":{"message":"permission denied cookie=secret"}}""" to "没有此 YouTube Music 歌单的编辑权限",
            """{"alerts":[{"alertRenderer":{"type":"INFO"}},{"alertRenderer":{"type":"ERROR","text":{"simpleText":"already in playlist secret"}}}]}""" to "该歌曲已在此歌单中",
            """{"status":"STATUS_FAILED","error":{"message":"sign in secret"}}""" to "请重新登录 YouTube Music 后再操作",
        )
        cases.forEach { (text, expected) ->
            val error = assertThrows(IOException::class.java) { YouTubeMusicClient.validateRawResponse(text, true) }
            assertEquals(expected, error.message)
            assertFalse(error.message.orEmpty().contains("secret"))
        }
    }

    @Test
    fun rawPlaylistEditsPreserveFailedDuplicateDialogsAndValidateAuthentication() {
        val duplicate = """{"status":"STATUS_FAILED","actions":[{"confirmDialogRenderer":{"dialogMessages":[{"runs":[{"text":"此视频已添加到该播放列表中"}]}]}}]}"""
        assertSame(duplicate, YouTubeMusicClient.validateRawResponse(duplicate, true, playlistEdit = true))

        val loggedOut = """{"responseContext":{"mainAppWebResponseContext":{"loggedOut":true}}}"""
        assertThrows(IOException::class.java) {
            YouTubeMusicClient.validateRawResponse(loggedOut, true, playlistEdit = true)
        }
    }

}
