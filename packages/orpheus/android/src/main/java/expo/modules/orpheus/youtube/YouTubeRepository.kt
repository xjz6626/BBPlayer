package expo.modules.orpheus.youtube

import android.content.Context
import androidx.media3.common.C
import java.io.IOException
import java.net.URI
import java.util.Base64
import java.util.concurrent.TimeUnit
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.jsonObject
import kotlinx.serialization.json.jsonPrimitive
import okhttp3.HttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.RequestBody.Companion.toRequestBody
import org.schabi.newpipe.extractor.NewPipe
import org.schabi.newpipe.extractor.Page
import org.schabi.newpipe.extractor.ServiceList
import org.schabi.newpipe.extractor.downloader.Downloader
import org.schabi.newpipe.extractor.downloader.Request
import org.schabi.newpipe.extractor.downloader.Response
import org.schabi.newpipe.extractor.localization.ContentCountry
import org.schabi.newpipe.extractor.localization.Localization
import org.schabi.newpipe.extractor.services.youtube.linkHandler.YoutubeSearchQueryHandlerFactory
import org.schabi.newpipe.extractor.stream.DeliveryMethod
import org.schabi.newpipe.extractor.stream.AudioTrackType
import org.schabi.newpipe.extractor.stream.StreamInfo
import org.schabi.newpipe.extractor.stream.StreamInfoItem
import org.schabi.newpipe.extractor.exceptions.SignInConfirmNotBotException
import timber.log.Timber

@Serializable
data class YouTubeSong(
    val videoId: String,
    val title: String,
    val artistName: String,
    val artistUrl: String,
    val coverUrl: String?,
    val duration: Long,
)

@Serializable
data class YouTubeSearchPage(val items: List<YouTubeSong>, val continuation: String?)

@Serializable
private data class MusicContinuation(
    val query: String,
    val url: String?,
    val id: String?,
    val ids: List<String>?,
    val cookies: Map<String, String>?,
    val body: String?,
)

data class YouTubeAudio(
    val url: String,
    val streamId: String,
    val codecs: String?,
    val bandwidth: Long,
    val contentLength: Long = resolveContentLength(url),
    val headers: Map<String, String> = resolvePlaybackHeaders(url),
)

internal const val YOUTUBE_WEB_USER_AGENT =
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/155.0.0.0 Safari/537.36"

/** Use the extractor's length when available; signed URLs commonly carry the same value as clen. */
internal fun resolveContentLength(streamUrl: String, extractedLength: Long? = null): Long =
    extractedLength?.takeIf { it > 0 }
        ?: streamUrl.toHttpUrlOrNull()?.queryParameter("clen")?.toLongOrNull()?.takeIf { it > 0 }
        ?: C.LENGTH_UNSET.toLong()

/** Playback must use the same client family as the signed URL, including its browser headers. */
fun resolvePlaybackHeaders(streamUrl: String, extractedUserAgent: String? = null): Map<String, String> {
    val client = streamUrl.toHttpUrlOrNull()?.queryParameter("c").orEmpty().uppercase(java.util.Locale.ROOT)
    val mobile = client.startsWith("ANDROID") || client.startsWith("IOS")
    val fallback = when {
        client.startsWith("ANDROID_VR") ->
            "com.google.android.apps.youtube.vr.oculus/1.65.10 (Linux; U; Android 12; en_US; Quest 3 Build/SQ3A.220605.009.A1)"
        client.startsWith("ANDROID") ->
            "com.google.android.youtube/19.44.38 (Linux; U; Android 14; en_US; Pixel 8 Build/AP2A.240905.003) gzip"
        client.startsWith("IOS") ->
            "com.google.ios.youtube/19.45.4 (iPhone16,2; U; CPU iOS 18_1 like Mac OS X;)"
        else -> YOUTUBE_WEB_USER_AGENT
    }
    return buildMap {
        put("User-Agent", extractedUserAgent?.takeIf { it.isNotBlank() && it != "Mozilla/5.0" } ?: fallback)
        if (!mobile) {
            put("Origin", "https://www.youtube.com")
            put("Referer", "https://www.youtube.com/")
        }
    }
}

/** Replace client headers case-insensitively, including browser headers absent on mobile clients. */
internal fun mergePlaybackHeaders(existing: Map<String, String>, playback: Map<String, String>) =
    existing.filterKeys {
        !it.equals("User-Agent", true) && !it.equals("Origin", true) && !it.equals("Referer", true)
    } + playback

private const val PLAYER_PATH = "/youtubei/v1/player"
private val authenticatedClients = setOf("WEB", "WEB_REMIX", "MWEB", "VISIONOS")

private fun Request.innertubeClientName(): String? = dataToSend()?.let { data ->
    runCatching {
        YouTubeMusicClient.json.parseToJsonElement(data.toString(Charsets.UTF_8)).jsonObject["context"]
            ?.jsonObject?.get("client")?.jsonObject?.get("clientName")?.jsonPrimitive?.content
    }.getOrNull()
} ?: headers().entries.firstOrNull { it.key.equals("X-Youtube-Client-Name", true) }
    ?.value?.firstOrNull()?.let { if (it == "1") "WEB" else it }

/** Public music search and expiring audio URLs; no account cookies are shared with Bilibili. */
object YouTubeRepository {
    private val json = Json { ignoreUnknownKeys = true }
    private val videoIdPattern = Regex("[A-Za-z0-9_-]{11}")
    private val client = OkHttpClient.Builder().callTimeout(20, TimeUnit.SECONDS).build()
    private val audioCache = YouTubeAudioCache(::extractAudio)
    // Extraction is synchronous. Scope observations to this extraction so concurrent clients/videos
    // cannot lend each other an unrelated User-Agent.
    private val extractionUserAgents = ThreadLocal<MutableMap<String, String>>()
    private val authenticatedSession = ThreadLocal<YouTubeSession>()
    @Volatile private var accountStore: YouTubeAccountStore? = null

    internal fun initialize(context: Context) {
        accountStore = YouTubeAccountStore(context.applicationContext)
    }

    internal fun resetConnections() = client.connectionPool.evictAll()

    private val initialized by lazy {
        NewPipe.init(object : Downloader() {
            override fun execute(request: Request): Response {
                val builder = okhttp3.Request.Builder().url(request.url())
                    .header("User-Agent", YOUTUBE_WEB_USER_AGENT)
                request.headers().forEach { (name, values) ->
                    builder.removeHeader(name)
                    values.forEach { builder.addHeader(name, it) }
                }
                val authHeaders = authenticatedRequestHeaders(request, authenticatedSession.get())
                authHeaders.forEach { (name, value) -> builder.header(name, value) }
                if (authHeaders.isNotEmpty() && request.url().toHttpUrlOrNull()?.encodedPath == PLAYER_PATH) {
                    Timber.i("YouTube player auth attached clientName=%s", request.innertubeClientName())
                }
                extractionUserAgents.get()?.let { captureUserAgent(request, it) }
                val body = request.dataToSend()?.toRequestBody()
                    ?: if (request.httpMethod() in listOf("POST", "PUT", "PATCH")) ByteArray(0).toRequestBody() else null
                builder.method(request.httpMethod(), body)
                return client.newCall(builder.build()).execute().use { response ->
                    Response(response.code, response.message, response.headers.toMultimap(),
                        response.body?.string().orEmpty(), response.request.url.toString())
                }
            }
        }, Localization("ja", "JP"), ContentCountry("JP"))
        true
    }

    fun searchMusic(query: String, continuation: String?): String {
        check(initialized)
        val keyword = query.trim()
        require(keyword.isNotEmpty() && keyword.length <= 200) { "请输入歌曲或歌手名称（最多 200 字）" }
        val handler = ServiceList.YouTube.searchQHFactory.fromQuery(
            keyword, listOf(YoutubeSearchQueryHandlerFactory.MUSIC_SONGS), "")
        val extractor = ServiceList.YouTube.getSearchExtractor(handler)
        val page = if (continuation.isNullOrEmpty()) {
            extractor.fetchPage()
            extractor.initialPage
        } else {
            require(continuation.length < 100_000) { "分页信息过长" }
            val token = json.decodeFromString<MusicContinuation>(continuation)
            require(token.query == keyword) { "搜索条件已改变，请重新搜索" }
            val uri = URI(token.url ?: "")
            require(uri.scheme == "https" && uri.host in setOf("music.youtube.com", "www.youtube.com", "youtube.com"))
            extractor.getPage(Page(token.url, token.id, token.ids, token.cookies,
                token.body?.let { Base64.getDecoder().decode(it) }))
        }
        val items = page.items.filterIsInstance<StreamInfoItem>().mapNotNull { item ->
            val id = ServiceList.YouTube.streamLHFactory.getId(item.url)
            if (!videoIdPattern.matches(id) || item.duration <= 0) null
            else YouTubeSong(id, item.name, item.uploaderName.orEmpty(), item.uploaderUrl.orEmpty(),
                YouTubeImageUrl.resolve(item.thumbnails.maxByOrNull { it.height }?.url), item.duration)
        }.distinctBy { it.videoId }
        val next = page.nextPage?.takeIf { Page.isValid(it) }?.let {
            json.encodeToString(MusicContinuation(keyword, it.url, it.id, it.ids, it.cookies,
                it.body?.let { bytes -> Base64.getEncoder().encodeToString(bytes) }))
        }
        return json.encodeToString(YouTubeSearchPage(items, next))
    }

    fun resolveAudio(videoId: String): YouTubeAudio {
        require(videoIdPattern.matches(videoId)) { "无效的 YouTube 歌曲 ID" }
        return audioCache.resolve(videoId)
    }

    fun invalidateAudio(videoId: String) = audioCache.invalidate(videoId)

    fun prefetchAudio(videoId: String) {
        if (videoIdPattern.matches(videoId)) audioCache.prefetch(videoId)
    }

    private fun extractAudio(videoId: String): YouTubeAudio {
        check(initialized)
        val agents = mutableMapOf<String, String>()
        var authenticatedFallback = false
        extractionUserAgents.set(agents)
        val info = try {
            try {
                StreamInfo.getInfo(ServiceList.YouTube, "https://www.youtube.com/watch?v=$videoId")
            } catch (error: Exception) {
                if (!error.hasSignInConfirmNotBotCause()) throw error
                Timber.i("YouTube anonymous extraction hit bot confirmation video=%s", videoId)
                val session = accountStore?.read()?.takeIf { YouTubeMusicClient.authCookie(it.cookie) != null }
                if (session == null) {
                    Timber.w("YouTube authenticated fallback unavailable video=%s", videoId)
                    throw IOException(botConfirmationMessage(loggedIn = false), error)
                }
                authenticatedSession.set(session)
                try {
                    StreamInfo.getInfo(ServiceList.YouTube, "https://www.youtube.com/watch?v=$videoId")
                        .also { authenticatedFallback = true }
                } catch (fallbackError: Exception) {
                    if (fallbackError.hasSignInConfirmNotBotCause()) {
                        Timber.w("YouTube authenticated fallback hit bot confirmation video=%s", videoId)
                        throw IOException(botConfirmationMessage(loggedIn = true), fallbackError)
                    }
                    Timber.w(fallbackError, "YouTube authenticated fallback failed video=%s", videoId)
                    throw fallbackError
                } finally {
                    authenticatedSession.remove()
                }
            }
        } finally {
            extractionUserAgents.remove()
        }
        val streams = info.audioStreams.filter { it.isUrl && it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP }
        val stream = streams.filter { it.audioTrackType == null || it.audioTrackType == AudioTrackType.ORIGINAL }
            .ifEmpty { streams }
            .maxByOrNull { it.averageBitrate } ?: throw IOException("这首歌曲暂无可播放的音轨")
        val streamClient = stream.content.toHttpUrlOrNull()?.queryParameter("c")?.uppercase(java.util.Locale.ROOT)
        if (authenticatedFallback) {
            Timber.i("YouTube authenticated fallback succeeded video=%s c=%s", videoId, streamClient ?: "unknown")
        }
        return YouTubeAudio(stream.content, "${stream.id}:${stream.audioTrackId.orEmpty()}",
            stream.codec ?: stream.format?.name, stream.averageBitrate.toLong() * 1000,
            resolveContentLength(stream.content, stream.itagItem?.contentLength),
            resolvePlaybackHeaders(stream.content, agents[streamClient]))
    }
}

internal fun Throwable.hasSignInConfirmNotBotCause(): Boolean {
    var current: Throwable? = this
    while (current != null) {
        if (current is SignInConfirmNotBotException) return true
        current = current.cause
    }
    return false
}

internal fun botConfirmationMessage(loggedIn: Boolean): String = if (loggedIn) {
    "当前代理节点 IP 触发 YouTube 风控，请切换代理节点"
} else {
    "当前代理节点 IP 触发 YouTube 风控，请切换代理节点或登录 YouTube Music"
}

// NewPipe v0.27.1 sends the VISIONOS player POST to the YouTube API host.
private fun HttpUrl.isYouTubePlayerApi() = isHttps && host == "youtubei.googleapis.com" &&
    port == 443 && encodedPath == PLAYER_PATH

internal fun captureUserAgent(request: Request, agents: MutableMap<String, String>) {
    val url = request.url().toHttpUrlOrNull() ?: return
    if (url.host != "youtube.com" && !url.host.endsWith(".youtube.com") &&
        url.host != "googlevideo.com" && !url.host.endsWith(".googlevideo.com") && !url.isYouTubePlayerApi()) return
    val agent = request.headers().entries.firstOrNull { it.key.equals("User-Agent", true) }
        ?.value?.firstOrNull()?.takeIf { it.isNotBlank() && it != "Mozilla/5.0" } ?: return
    val client = url.queryParameter("c") ?: request.innertubeClientName() ?: return
    agents[client.uppercase(java.util.Locale.ROOT)] = agent
}

internal fun authenticatedRequestHeaders(request: Request, session: YouTubeSession?): Map<String, String> {
    if (session == null || YouTubeMusicClient.authCookie(session.cookie) == null) return emptyMap()
    val url = request.url().toHttpUrlOrNull() ?: return emptyMap()
    if (!url.isHttps || url.port != 443) return emptyMap()
    val clientName = if (url.encodedPath.startsWith("/youtubei/")) {
        request.innertubeClientName()?.takeIf { it in authenticatedClients } ?: return emptyMap()
    } else null
    val origin = when {
        url.host in setOf("youtube.com", "www.youtube.com", "music.youtube.com") -> "https://${url.host}"
        url.isYouTubePlayerApi() && request.httpMethod() == "POST" && clientName == "VISIONOS" -> "https://www.youtube.com"
        else -> return emptyMap()
    }
    return buildMap {
        put("Cookie", session.cookie)
        put("Authorization", YouTubeMusicClient.authorization(session.cookie, origin))
        put("X-Origin", origin)
        put("X-Goog-AuthUser", session.authUser)
        session.visitorData.takeIf { it.isNotEmpty() }?.let { put("X-Goog-Visitor-Id", it) }
    }
}
