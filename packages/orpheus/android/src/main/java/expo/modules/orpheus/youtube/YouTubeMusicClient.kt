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

/** Only fixed YouTube API origins are allowed. Persisted credentials are never returned to JS. */
internal object YouTubeMusicClient {
    val json = Json { ignoreUnknownKeys = true }
    private val client = OkHttpClient.Builder().callTimeout(25, TimeUnit.SECONDS)
        .followRedirects(false).followSslRedirects(false).build()
    private val endpoints = setOf("browse", "next", "search", "account/account_menu", "like/like", "like/removelike",
        "subscription/subscribe", "subscription/unsubscribe", "browse/edit_playlist")

    private val publicBrowseIds = setOf("FEmusic_home", "FEmusic_explore", "FEmusic_new_releases")

    internal fun isPublicRequest(endpoint: String, payload: JsonObject, subscriptions: Boolean): Boolean {
        if (subscriptions) return false
        if (endpoint == "search" || endpoint == "next") return true
        if (endpoint != "browse") return false
        // An explicit private browseId must never become public by adding a continuation.
        val browseId = (payload["browseId"] as? JsonPrimitive)?.contentOrNull
            ?: return !payload.containsKey("browseId") && hasContinuation(payload)
        return browseId in publicBrowseIds || browseId.startsWith("UC") ||
            browseId.startsWith("MPRE") || (browseId.startsWith("VL") && browseId != "VLLM")
    }

    private fun hasContinuation(payload: JsonObject): Boolean =
        (payload["continuation"] as? JsonPrimitive)?.contentOrNull?.isNotBlank() == true

    fun cookieValue(cookie: String, name: String): String? = cookie.split(';').firstNotNullOfOrNull {
        val pair = it.trim().split('=', limit = 2)
        pair.getOrNull(1)?.takeIf { _ -> pair[0] == name }
    }

    fun authorization(cookie: String, origin: String, seconds: Long = System.currentTimeMillis() / 1000): String {
        val sapisid = cookieValue(cookie, "SAPISID") ?: cookieValue(cookie, "__Secure-3PAPISID")
            ?: throw IOException("YouTube 登录已失效，请重新登录")
        val digest = MessageDigest.getInstance("SHA-1").digest("$seconds $sapisid $origin".toByteArray())
        return "SAPISIDHASH ${seconds}_" + digest.joinToString("") { "%02x".format(it) }
    }

    fun request(session: YouTubeSession?, endpoint: String, payload: JsonObject, subscriptions: Boolean = false): JsonObject {
        require(endpoint in endpoints) { "不支持的 YouTube Music 操作" }
        val browseId = (payload["browseId"] as? JsonPrimitive)?.contentOrNull
        require(!subscriptions || (endpoint == "browse" &&
            (browseId == "FEsubscriptions" || (!payload.containsKey("browseId") && hasContinuation(payload)))))
        if (session == null && !isPublicRequest(endpoint, payload, subscriptions)) throw IOException("请先登录 YouTube Music")
        val origin = if (subscriptions) "https://www.youtube.com" else "https://music.youtube.com"
        val date = SimpleDateFormat("yyyyMMdd", Locale.US).apply { timeZone = TimeZone.getTimeZone("UTC") }.format(Date())
        val context = buildJsonObject {
            putJsonObject("client") {
                put("clientName", if (subscriptions) "WEB" else "WEB_REMIX")
                put("clientVersion", if (subscriptions) "2.$date.01.00" else session?.clientVersion?.takeIf { it.isNotBlank() } ?: "1.$date.01.00")
                put("hl", "zh-CN"); put("gl", "JP")
                session?.visitorData?.takeIf { it.isNotEmpty() }?.let { put("visitorData", it) }
            }
            putJsonObject("user") {
                session?.delegatedSessionId?.takeIf { it.isNotEmpty() }?.let { put("onBehalfOfUser", it) }
            }
        }
        val body = JsonObject(payload.filterKeys { it != "context" } + ("context" to context))
        val url = "$origin/youtubei/v1/$endpoint".toHttpUrl().newBuilder().addQueryParameter("alt", "json").apply {
            payload["continuation"]?.jsonPrimitive?.contentOrNull?.let {
                require(it.length < 50_000)
                addQueryParameter("continuation", it); addQueryParameter("ctoken", it); addQueryParameter("type", "next")
            }
        }.build()
        val builder = okhttp3.Request.Builder().url(url)
            .header("Origin", origin).header("X-Origin", origin).header("Referer", "$origin/")
            .header("User-Agent", "Mozilla/5.0")
            .header("X-Youtube-Client-Name", if (subscriptions) "1" else "67")
            .header("X-Youtube-Client-Version", context["client"]!!.jsonObject["clientVersion"]!!.jsonPrimitive.content)
            .post(json.encodeToString(body).toRequestBody("application/json".toMediaType()))
        session?.let {
            builder.header("Cookie", it.cookie).header("Authorization", authorization(it.cookie, origin))
                .header("X-Goog-AuthUser", it.authUser)
            if (it.visitorData.isNotEmpty()) builder.header("X-Goog-Visitor-Id", it.visitorData)
            if (it.delegatedSessionId.isNotEmpty()) builder.header("X-Goog-PageId", it.delegatedSessionId)
        }
        return client.newCall(builder.build()).execute().use { response ->
            if (response.code in setOf(401, 403)) throw IOException("YouTube 登录失效或没有访问权限，请重新登录")
            if (!response.isSuccessful) throw IOException("YouTube Music 请求失败（${response.code}）")
            val result = runCatching { json.parseToJsonElement(response.body?.string().orEmpty()).jsonObject }
                .getOrElse { throw IOException("YouTube Music 返回了无法识别的数据") }
            validateResponse(result, session != null)
        }
    }

    internal fun validateResponse(result: JsonObject, authenticated: Boolean): JsonObject {
        val loggedOut = result["responseContext"]?.jsonObject?.get("mainAppWebResponseContext")
            ?.jsonObject?.get("loggedOut")?.jsonPrimitive?.booleanOrNull == true
        if (authenticated && loggedOut) throw IOException("YouTube 登录已失效，请重新登录")
        val status = result["status"]?.jsonPrimitive?.contentOrNull
        val hasErrorAlert = findObject(result, "alertRenderer")?.get("type")?.jsonPrimitive?.contentOrNull == "ERROR"
        if ("error" in result || status in setOf("STATUS_FAILED", "STATUS_ERROR", "FAILED") || hasErrorAlert) {
            throw IOException("YouTube Music 未能完成操作，请检查权限后重试")
        }
        return result
    }

    fun validate(session: YouTubeSession): YouTubeSession {
        require(session.cookie.length < 50_000 && !session.cookie.contains('\n') && !session.cookie.contains('\r'))
        require(session.authUser.matches(Regex("\\d{1,3}")))
        val response = request(session, "account/account_menu", buildJsonObject {})
        val header = findObject(response, "activeAccountHeaderRenderer")
            ?: throw IOException("未能确认 YouTube Music 账号，请完成登录或选择正确的频道")
        fun text(value: JsonElement?): String? = value?.jsonObject?.let { obj ->
            obj["simpleText"]?.jsonPrimitive?.contentOrNull ?: obj["runs"]?.jsonArray?.joinToString("") { it.jsonObject["text"]?.jsonPrimitive?.contentOrNull.orEmpty() }
        }
        val photo = findObject(header, "accountPhoto")?.get("thumbnails")?.jsonArray?.lastOrNull()?.jsonObject?.get("url")?.jsonPrimitive?.contentOrNull
        return session.copy(account = YouTubeMusicAccount(UUID.randomUUID().toString(), text(header["accountName"]) ?: "YouTube Music 用户", text(header["channelHandle"]), photo))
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

    private fun findObject(value: JsonElement, key: String): JsonObject? = when (value) {
        is JsonObject -> value[key]?.let { it as? JsonObject } ?: value.values.firstNotNullOfOrNull { findObject(it, key) }
        is JsonArray -> value.firstNotNullOfOrNull { findObject(it, key) }
        else -> null
    }
}
