package expo.modules.orpheus.youtube

import java.io.IOException
import java.security.MessageDigest
import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.*
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.HttpUrl.Companion.toHttpUrl

@Serializable
data class YouTubeMusicAccount(val revision: String, val name: String, val handle: String?, val avatarUrl: String?)

@Serializable
internal data class YouTubeSession(
    val cookie: String,
    val visitorData: String = "",
    val authUser: String = "0",
    val delegatedSessionId: String = "",
    val clientVersion: String = "",
    val account: YouTubeMusicAccount? = null,
)

internal data class RequestPlan(
    val origin: String,
    val clientName: String,
    val clientVersion: String,
    val clientNameHeader: String,
    val userAgent: String,
    val authenticated: Boolean,
    val apiPath: String,
    val appendContinuationQuery: Boolean,
)

private const val DESKTOP_USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36"

private fun parseCookiePair(pair: String): Pair<String, String>? {
    val separator = pair.indexOf('=')
    if (separator < 0) return null
    val name = pair.substring(0, separator).trim()
    return name.takeIf { it.isNotEmpty() }?.let { it to pair.substring(separator + 1).trim() }
}

internal fun parseCookieHeader(cookie: String): Map<String, String> =
    cookie.split(';').mapNotNull(::parseCookiePair).toMap()

internal fun mergeResponseCookies(existingCookie: String, setCookieHeaders: List<String>): String? {
    if (setCookieHeaders.isEmpty()) return null
    val existing = parseCookieHeader(existingCookie)
    val merged = existing.toMutableMap()
    for (header in setCookieHeaders) {
        val (name, value) = parseCookiePair(header.substringBefore(';')) ?: continue
        if (value.isEmpty() || value.equals("deleted", ignoreCase = true)) continue
        val expiresImmediately = header.substringAfter(';', "").split(';').any { attribute ->
            val (key, age) = parseCookiePair(attribute) ?: return@any false
            key.equals("Max-Age", ignoreCase = true) && age.toLongOrNull()?.let { it <= 0 } == true
        }
        if (!expiresImmediately) merged[name] = value
    }
    return merged.takeIf { it != existing }?.entries?.joinToString("; ") { (name, value) -> "$name=$value" }
}

internal fun buildRequestPlan(session: YouTubeSession?, endpoint: String, subscriptions: Boolean, date: String): RequestPlan {
    val nativeLyrics = endpoint == "lyrics/next" || endpoint == "lyrics/browse"
    val publicWeb = endpoint == "web/next"
    if (nativeLyrics || publicWeb) return RequestPlan(
        origin = if (publicWeb) "https://www.youtube.com" else "https://music.youtube.com",
        apiPath = endpoint.substringAfter('/'),
        clientName = if (publicWeb) "WEB" else "ANDROID_MUSIC",
        clientVersion = if (publicWeb) "2.$date.01.00" else "7.29.52",
        clientNameHeader = if (publicWeb) "1" else "21",
        userAgent = if (publicWeb) DESKTOP_USER_AGENT else "com.google.android.apps.youtube.music/7.29.52 (Linux; U; Android 14)",
        authenticated = false,
        appendContinuationQuery = false,
    )
    val publicPlayer = endpoint == "player" && !subscriptions
    val web = subscriptions || publicPlayer
    return RequestPlan(
        origin = if (web) "https://www.youtube.com" else "https://music.youtube.com",
        clientName = if (web) "WEB" else "WEB_REMIX",
        clientVersion = if (web) "2.$date.01.00" else session?.clientVersion?.takeIf { it.isNotBlank() } ?: "1.$date.01.00",
        clientNameHeader = if (web) "1" else "67",
        userAgent = if (publicPlayer) DESKTOP_USER_AGENT else "Mozilla/5.0",
        authenticated = session != null && !publicPlayer,
        apiPath = endpoint,
        appendContinuationQuery = true,
    )
}

/** Only fixed YouTube API origins are allowed. Persisted credentials are never returned to JS. */
internal object YouTubeMusicClient {
    val json = Json { ignoreUnknownKeys = true }
    private val client = OkHttpClient.Builder().callTimeout(25, TimeUnit.SECONDS)
        .followRedirects(false).followSslRedirects(false).build()

    fun resetConnections() {
        client.connectionPool.evictAll()
        YouTubeRepository.resetConnections()
    }

    private val endpoints = setOf("browse", "next", "search", "account/account_menu", "like/like", "like/removelike",
        "subscription/subscribe", "subscription/unsubscribe", "browse/edit_playlist", "playlist/create", "playlist/get_add_to_playlist", "player", "web/next", "lyrics/next", "lyrics/browse")

    private val publicBrowseIds = setOf("FEmusic_home", "FEmusic_explore", "FEmusic_new_releases")

    internal fun isPublicRequest(endpoint: String, payload: JsonObject, subscriptions: Boolean): Boolean {
        if (subscriptions) return false
        if (endpoint in setOf("web/next", "lyrics/next", "lyrics/browse")) return true
        if (endpoint == "search" || endpoint == "next" || endpoint == "player") return true
        if (endpoint != "browse") return false
        // An explicit private browseId must never become public by adding a continuation.
        val browseId = (payload["browseId"] as? JsonPrimitive)?.contentOrNull
            ?: return !payload.containsKey("browseId") && hasContinuation(payload)
        return browseId in publicBrowseIds || browseId.startsWith("UC") ||
            browseId.startsWith("MPRE") || browseId.startsWith("MPLYt") || (browseId.startsWith("VL") && browseId != "VLLM")
    }

    private fun hasContinuation(payload: JsonObject): Boolean =
        (payload["continuation"] as? JsonPrimitive)?.contentOrNull?.isNotBlank() == true

    /** Virtual read-only routes must be validated even when a session is available. */
    internal fun validatePayload(endpoint: String, payload: JsonObject, subscriptions: Boolean) {
        fun string(key: String) = (payload[key] as? JsonPrimitive)?.takeIf { it.isString }?.content
        val validVideo = string("videoId")?.matches(Regex("[A-Za-z0-9_-]{11}")) == true
        when (endpoint) {
            "web/next" -> require(!subscriptions && (validVideo ||
                string("continuation")?.let { it.isNotBlank() && it.length < 50_000 } == true))
            "lyrics/next" -> require(!subscriptions && validVideo)
            "lyrics/browse" -> require(!subscriptions && string("browseId")?.startsWith("MPLYt") == true)
        }
        if (endpoint in setOf("web/next", "lyrics/next", "lyrics/browse") && payload.containsKey("continuation")) {
            require(string("continuation")?.let { it.isNotBlank() && it.length < 50_000 } == true)
        }
    }

    fun cookieValue(cookie: String, name: String): String? = cookie.split(';').firstNotNullOfOrNull {
        val pair = it.trim().split('=', limit = 2)
        pair.getOrNull(1)?.takeIf { _ -> pair[0] == name }
    }

    fun authCookie(cookie: String): String? = listOf("SAPISID", "__Secure-3PAPISID").firstNotNullOfOrNull { name ->
        cookieValue(cookie, name)?.takeIf { it.isNotBlank() && !it.equals("deleted", ignoreCase = true) }
    }

    fun authorization(cookie: String, origin: String, seconds: Long = System.currentTimeMillis() / 1000): String {
        val sapisid = authCookie(cookie) ?: throw IOException("YouTube 登录已失效，请重新登录")
        val digest = MessageDigest.getInstance("SHA-1").digest("$seconds $sapisid $origin".toByteArray())
        return "SAPISIDHASH ${seconds}_" + digest.joinToString("") { "%02x".format(it) }
    }

    fun request(session: YouTubeSession?, endpoint: String, payload: JsonObject, subscriptions: Boolean = false,
        onSessionUpdated: ((YouTubeSession) -> Unit)? = null): JsonObject =
        performRequest(session, endpoint, payload, subscriptions, onSessionUpdated, ::parseResponse)

    fun requestRawJson(session: YouTubeSession?, endpoint: String, payload: JsonObject, subscriptions: Boolean = false,
        onSessionUpdated: ((YouTubeSession) -> Unit)? = null): String =
        performRequest(session, endpoint, payload, subscriptions, onSessionUpdated) { responseText, authenticated ->
            validateRawResponse(responseText, authenticated, playlistEdit = endpoint == "browse/edit_playlist")
        }

    private fun <T> performRequest(session: YouTubeSession?, endpoint: String, payload: JsonObject, subscriptions: Boolean,
        onSessionUpdated: ((YouTubeSession) -> Unit)?, decode: (String, Boolean) -> T): T {
        require(endpoint in endpoints) { "不支持的 YouTube Music 操作" }
        validatePayload(endpoint, payload, subscriptions)
        val browseId = (payload["browseId"] as? JsonPrimitive)?.contentOrNull
        require(!subscriptions || (endpoint == "browse" &&
            (browseId == "FEsubscriptions" || (!payload.containsKey("browseId") && hasContinuation(payload)))))
        if (session == null && !isPublicRequest(endpoint, payload, subscriptions)) throw IOException("请先登录 YouTube Music")
        val date = SimpleDateFormat("yyyyMMdd", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date())
        val plan = buildRequestPlan(session, endpoint, subscriptions, date)
        val origin = plan.origin
        val requestSession = session.takeIf { plan.authenticated }
        val context = buildJsonObject {
            putJsonObject("client") {
                put("clientName", plan.clientName)
                put("clientVersion", plan.clientVersion)
                put("hl", "zh-CN"); put("gl", "JP")
                requestSession?.visitorData?.takeIf { it.isNotEmpty() }?.let { put("visitorData", it) }
            }
            putJsonObject("user") {
                requestSession?.delegatedSessionId?.takeIf { it.isNotEmpty() }?.let { put("onBehalfOfUser", it) }
            }
        }
        val body = JsonObject(payload.filterKeys { it != "context" } + ("context" to context))
        val url = "$origin/youtubei/v1/${plan.apiPath}".toHttpUrl().newBuilder().addQueryParameter("alt", "json").apply {
            if (plan.appendContinuationQuery) payload["continuation"]?.jsonPrimitive?.contentOrNull?.let {
                require(it.length < 50_000)
                addQueryParameter("continuation", it); addQueryParameter("ctoken", it); addQueryParameter("type", "next")
            }
        }.build()
        val builder = okhttp3.Request.Builder().url(url)
            .header("Origin", origin).header("X-Origin", origin).header("Referer", "$origin/")
            .header("User-Agent", plan.userAgent)
            .header("X-Youtube-Client-Name", plan.clientNameHeader)
            .header("X-Youtube-Client-Version", plan.clientVersion)
            .post(json.encodeToString(body).toRequestBody("application/json".toMediaType()))
        requestSession?.let {
            builder.header("Cookie", it.cookie).header("Authorization", authorization(it.cookie, origin))
                .header("X-Goog-AuthUser", it.authUser)
            if (it.visitorData.isNotEmpty()) builder.header("X-Goog-Visitor-Id", it.visitorData)
            if (it.delegatedSessionId.isNotEmpty()) builder.header("X-Goog-PageId", it.delegatedSessionId)
        }
        return client.newCall(builder.build()).execute().use { response ->
            if (requestSession != null && onSessionUpdated != null) {
                mergeResponseCookies(requestSession.cookie, response.headers("Set-Cookie"))?.let { cookie ->
                    onSessionUpdated(requestSession.copy(cookie = cookie))
                }
            }
            if (response.code in setOf(401, 403)) throw IOException("YouTube 登录失效或没有访问权限，请重新登录")
            if (!response.isSuccessful) throw IOException("YouTube Music 请求失败（${response.code}）")
            decode(response.body?.string().orEmpty(), plan.authenticated)
        }
    }

    private fun parseResponse(responseText: String, authenticated: Boolean, playlistEdit: Boolean = false): JsonObject {
        val result = runCatching { json.parseToJsonElement(responseText).jsonObject }
            .getOrElse { throw IOException("YouTube Music 返回了无法识别的数据") }
        return validateResponse(result, authenticated, playlistEdit)
    }

    /** Validate raw responses without serializing the renderer tree again. */
    internal fun validateRawResponse(responseText: String, authenticated: Boolean, playlistEdit: Boolean = false): String {
        parseResponse(responseText, authenticated, playlistEdit)
        return responseText
    }

    internal fun validateResponse(result: JsonObject, authenticated: Boolean, playlistEdit: Boolean = false): JsonObject {
        val loggedOut = result["responseContext"]?.jsonObject?.get("mainAppWebResponseContext")
            ?.jsonObject?.get("loggedOut")?.jsonPrimitive?.booleanOrNull == true
        if (authenticated && loggedOut) throw IOException("YouTube 登录已失效，请重新登录")
        // The playlist edit parser checks duplicate dialogs before interpreting STATUS_FAILED.
        if (playlistEdit) return result
        val status = result["status"]?.jsonPrimitive?.contentOrNull
        val errorAlerts = findObjects(result, "alertRenderer").filter {
            (it["type"] as? JsonPrimitive)?.contentOrNull == "ERROR"
        }
        if (result["error"] != null && result["error"] != JsonNull ||
            status in setOf("STATUS_FAILED", "STATUS_ERROR", "FAILED") || errorAlerts.isNotEmpty()) {
            // Never echo server text: it can contain account data or credentials. Classify
            // only known error phrases and expose a fixed, localized, non-sensitive hint.
            val hints = errorAlerts.mapNotNull { it["text"] } + listOfNotNull((result["error"] as? JsonObject)?.get("message"))
            val text = hints.joinToString(" ") { it.toString().take(2000) }
            val message = when {
                Regex("permission|forbidden|not allowed|权限|无权", RegexOption.IGNORE_CASE).containsMatchIn(text) -> "没有此 YouTube Music 歌单的编辑权限"
                Regex("sign.?in|log.?in|登录", RegexOption.IGNORE_CASE).containsMatchIn(text) -> "请重新登录 YouTube Music 后再操作"
                Regex("duplicate|already (in|exists|contains)|已(在|存在|包含)|重复", RegexOption.IGNORE_CASE).containsMatchIn(text) -> "该歌曲已在此歌单中"
                else -> "YouTube Music 未能完成操作，请检查权限后重试"
            }
            throw IOException(message)
        }
        return result
    }

    fun validate(session: YouTubeSession): YouTubeSession {
        require(session.cookie.length < 50_000 && !session.cookie.contains('\n') && !session.cookie.contains('\r'))
        require(session.authUser.matches(Regex("\\d{1,3}")))
        var validatedSession = session
        val response = request(session, "account/account_menu", buildJsonObject {}) { validatedSession = it }
        val header = findObject(response, "activeAccountHeaderRenderer")
            ?: throw IOException("未能确认 YouTube Music 账号，请完成登录或选择正确的频道")
        fun text(value: JsonElement?): String? = value?.jsonObject?.let { obj ->
            obj["simpleText"]?.jsonPrimitive?.contentOrNull ?: obj["runs"]?.jsonArray?.joinToString("") { it.jsonObject["text"]?.jsonPrimitive?.contentOrNull.orEmpty() }
        }
        val photo = findObject(header, "accountPhoto")?.get("thumbnails")?.jsonArray?.lastOrNull()?.jsonObject?.get("url")?.jsonPrimitive?.contentOrNull
        return validatedSession.copy(account = YouTubeMusicAccount(UUID.randomUUID().toString(), text(header["accountName"]) ?: "YouTube Music 用户", text(header["channelHandle"]), photo))
    }

    fun importBrowserSession(input: String): YouTubeSession {
        require(input.length < 100_000) { "会话文件过大" }
        val root = runCatching { json.parseToJsonElement(input).jsonObject }
            .getOrElse { throw IOException("请选择浏览器认证 JSON 文件") }
        val values = (root["headers"] as? JsonObject ?: root).mapKeys { it.key.lowercase(Locale.ROOT) }
        fun field(vararg names: String) = names.firstNotNullOfOrNull { values[it]?.jsonPrimitive?.contentOrNull }.orEmpty()
        return validate(YouTubeSession(
            cookie = field("cookie"), visitorData = field("x-goog-visitor-id", "visitordata"),
            authUser = field("x-goog-authuser", "authuser").ifEmpty { "0" },
            delegatedSessionId = field("x-goog-pageid", "delegatedsessionid"),
            clientVersion = field("x-youtube-client-version", "clientversion"),
        ))
    }

    private fun findObjects(value: JsonElement, key: String): List<JsonObject> = when (value) {
        is JsonObject -> listOfNotNull(value[key] as? JsonObject) + value.values.flatMap { findObjects(it, key) }
        is JsonArray -> value.flatMap { findObjects(it, key) }
        else -> emptyList()
    }

    private fun findObject(value: JsonElement, key: String): JsonObject? = when (value) {
        is JsonObject -> value[key]?.let { it as? JsonObject } ?: value.values.firstNotNullOfOrNull { findObject(it, key) }
        is JsonArray -> value.firstNotNullOfOrNull { findObject(it, key) }
        else -> null
    }
}
