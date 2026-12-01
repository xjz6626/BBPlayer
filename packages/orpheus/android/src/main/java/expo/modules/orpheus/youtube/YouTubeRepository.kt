package expo.modules.orpheus.youtube

import java.io.IOException
import java.net.URI
import java.util.Base64
import java.util.concurrent.TimeUnit
import kotlinx.serialization.Serializable
import kotlinx.serialization.encodeToString
import kotlinx.serialization.json.Json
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

data class YouTubeAudio(val url: String, val streamId: String, val codecs: String?, val bandwidth: Long)

/** Public music search and expiring audio URLs; no account cookies are shared with Bilibili. */
object YouTubeRepository {
    private val json = Json { ignoreUnknownKeys = true }
    private val videoIdPattern = Regex("[A-Za-z0-9_-]{11}")
    private val client = OkHttpClient.Builder().callTimeout(20, TimeUnit.SECONDS).build()
    private data class CachedAudio(val audio: YouTubeAudio, val expiresAt: Long)
    private val audioCache = object : LinkedHashMap<String, CachedAudio>(32, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, CachedAudio>?) = size > 32
    }

    private val initialized by lazy {
        NewPipe.init(object : Downloader() {
            override fun execute(request: Request): Response {
                val builder = okhttp3.Request.Builder().url(request.url())
                    .header("User-Agent", "Mozilla/5.0")
                request.headers().forEach { (name, values) ->
                    builder.removeHeader(name)
                    values.forEach { builder.addHeader(name, it) }
                }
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
                item.thumbnails.maxByOrNull { it.height }?.url, item.duration)
        }.distinctBy { it.videoId }
        val next = page.nextPage?.takeIf { Page.isValid(it) }?.let {
            json.encodeToString(MusicContinuation(keyword, it.url, it.id, it.ids, it.cookies,
                it.body?.let { bytes -> Base64.getEncoder().encodeToString(bytes) }))
        }
        return json.encodeToString(YouTubeSearchPage(items, next))
    }

    fun resolveAudio(videoId: String): YouTubeAudio {
        require(videoIdPattern.matches(videoId)) { "无效的 YouTube 歌曲 ID" }
        val now = System.currentTimeMillis()
        synchronized(audioCache) { audioCache[videoId]?.takeIf { it.expiresAt > now }?.let { return it.audio } }
        check(initialized)
        val info = StreamInfo.getInfo(ServiceList.YouTube, "https://www.youtube.com/watch?v=$videoId")
        val streams = info.audioStreams.filter { it.isUrl && it.deliveryMethod == DeliveryMethod.PROGRESSIVE_HTTP }
        val stream = streams.filter { it.audioTrackType == null || it.audioTrackType == AudioTrackType.ORIGINAL }
            .ifEmpty { streams }
            .maxByOrNull { it.averageBitrate } ?: throw IOException("这首歌曲暂无可播放的音轨")
        val audio = YouTubeAudio(stream.content, "${stream.id}:${stream.audioTrackId.orEmpty()}",
            stream.codec ?: stream.format?.name, stream.averageBitrate.toLong() * 1000)
        // Signed URLs expire. Keep at most ten minutes and leave a margin before their expiry.
        val expiry = URI(audio.url).rawQuery?.split('&')?.firstOrNull { it.startsWith("expire=") }
            ?.substringAfter('=')?.toLongOrNull()?.times(1000)?.minus(60_000) ?: Long.MAX_VALUE
        synchronized(audioCache) { audioCache[videoId] = CachedAudio(audio, minOf(now + 600_000, expiry)) }
        return audio
    }
}
