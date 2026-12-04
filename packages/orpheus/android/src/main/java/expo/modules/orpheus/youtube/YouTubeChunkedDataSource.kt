package expo.modules.orpheus.youtube

import android.net.Uri
import androidx.core.net.toUri
import androidx.media3.common.C
import androidx.media3.common.PlaybackException
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceException
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener
import expo.modules.orpheus.util.DownloadUtil.StreamMismatchException
import java.io.EOFException
import java.io.IOException
import java.io.InterruptedIOException
import java.net.SocketTimeoutException

internal data class YouTubeStreamSpec(val videoId: String, val streamId: String, val contentLength: Long)

/** Limits CDN requests without exposing chunk boundaries or recoverable failures to Media3. */
@UnstableApi
internal class YouTubeChunkedDataSource(
    private val factory: DataSource.Factory,
    private val fallbackFactory: DataSource.Factory = factory,
    private val refreshAudio: (String) -> YouTubeAudio = { videoId ->
        YouTubeRepository.invalidateAudio(videoId)
        YouTubeRepository.resolveAudio(videoId)
    },
) : DataSource {
    private val listeners = mutableListOf<TransferListener>()
    private var upstream: DataSource? = null
    private var request: DataSpec? = null
    private var stream: YouTubeStreamSpec? = null
    private var position = 0L
    private var requestRemaining = C.LENGTH_UNSET.toLong()
    private var totalLength = C.LENGTH_UNSET.toLong()
    private var chunkEnd = 0L
    private var retries = 0
    private var refreshed = false
    private var currentUri: Uri? = null
    private var headers: Map<String, List<String>> = emptyMap()

    override fun addTransferListener(transferListener: TransferListener) {
        if (transferListener !in listeners) {
            listeners.add(transferListener)
            upstream?.addTransferListener(transferListener)
        }
    }

    override fun open(dataSpec: DataSpec): Long {
        check(request == null) { "DataSource already open" }
        request = dataSpec
        stream = dataSpec.customData as? YouTubeStreamSpec
        if (stream == null) return newSource(fallbackFactory).open(dataSpec)

        currentUri = dataSpec.uri
        position = dataSpec.position
        requestRemaining = dataSpec.length
        totalLength = checkNotNull(stream).contentLength.takeIf { it > 0 }
            ?: resolveContentLength(dataSpec.uri.toString())
        retries = 0
        refreshed = false
        if (totalLength != C.LENGTH_UNSET.toLong() && position > totalLength) {
            throw DataSourceException(PlaybackException.ERROR_CODE_IO_READ_POSITION_OUT_OF_RANGE)
        }
        if (atEnd()) return 0
        startChunk()
        ensureOpen()
        return remaining()
    }

    private fun newSource(sourceFactory: DataSource.Factory = factory): DataSource = sourceFactory.createDataSource().also { source ->
        upstream = source
        listeners.forEach(source::addTransferListener)
    }

    private fun remaining(): Long {
        val available = if (totalLength == C.LENGTH_UNSET.toLong()) C.LENGTH_UNSET.toLong()
            else (totalLength - position).coerceAtLeast(0)
        return when {
            requestRemaining == C.LENGTH_UNSET.toLong() -> available
            available == C.LENGTH_UNSET.toLong() -> requestRemaining
            else -> minOf(available, requestRemaining)
        }
    }

    private fun atEnd() = remaining() == 0L

    private fun startChunk() {
        val remaining = remaining()
        val size = if (remaining == C.LENGTH_UNSET.toLong()) CHUNK_SIZE else minOf(CHUNK_SIZE, remaining)
        chunkEnd = position + minOf(size, Long.MAX_VALUE - position)
        retries = 0
    }

    /** A retry retains chunkEnd and the retry budget, so partially read chunks cannot loop forever. */
    private fun ensureOpen() {
        while (upstream == null && !atEnd()) {
            val spec = checkNotNull(request).buildUpon()
                .setPosition(position)
                .setLength(chunkEnd - position)
                .build()
            try {
                val source = newSource()
                source.open(spec)
                currentUri = source.uri ?: spec.uri
                headers = source.responseHeaders
                if (totalLength == C.LENGTH_UNSET.toLong()) {
                    responseTotal(headers)?.let {
                        totalLength = it
                        chunkEnd = minOf(chunkEnd, it)
                    }
                }
            } catch (error: IOException) {
                // With no clen/Content-Range on earlier chunks, a range at EOF may return 416.
                if (error is HttpDataSource.InvalidResponseCodeException && error.responseCode == 416 &&
                    responseTotal(error.headerFields) == position) {
                    closeUpstream(error)
                    totalLength = position
                    return
                }
                recover(error)
            }
        }
    }

    override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
        if (length == 0) return 0
        checkNotNull(request) { "DataSource not open" }
        if (stream == null) return checkNotNull(upstream).read(buffer, offset, length)
        while (!atEnd()) {
            if (position == chunkEnd) {
                closeUpstream()
                startChunk()
            }
            ensureOpen()
            if (atEnd()) break
            try {
                val count = checkNotNull(upstream).read(buffer, offset, minOf(length.toLong(), chunkEnd - position).toInt())
                if (count == C.RESULT_END_OF_INPUT) {
                    if (totalLength != C.LENGTH_UNSET.toLong()) throw EOFException("YouTube range ended at $position before $chunkEnd")
                    // A short final range with no total-length metadata is still a valid EOF.
                    totalLength = position
                    break
                }
                if (count > 0) {
                    position += count
                    if (requestRemaining != C.LENGTH_UNSET.toLong()) requestRemaining -= count
                }
                return count
            } catch (error: IOException) {
                recover(error)
            }
        }
        return C.RESULT_END_OF_INPUT
    }

    private fun recover(error: IOException) {
        closeUpstream(error)
        val causes = generateSequence<Throwable>(error) { it.cause }.take(16).toList()
        if (Thread.currentThread().isInterrupted || causes.any {
                it is InterruptedIOException && it !is SocketTimeoutException
            } || causes.any { it is StreamMismatchException }) throw error
        val status = causes.filterIsInstance<HttpDataSource.InvalidResponseCodeException>().firstOrNull()?.responseCode
        if (status == 403 || status == 410) {
            if (refreshed) throw error
            refreshed = true
            val old = checkNotNull(stream)
            val audio = try {
                refreshAudio(old.videoId)
            } catch (refreshError: Exception) {
                if (refreshError is IOException) throw refreshError.apply { addSuppressed(error) }
                throw IOException("YouTube URL refresh failed", refreshError).apply { addSuppressed(error) }
            }
            if (audio.streamId != old.streamId || (totalLength != C.LENGTH_UNSET.toLong() &&
                    audio.contentLength > 0 && totalLength != audio.contentLength)) {
                throw StreamMismatchException(checkNotNull(request).key ?: old.videoId,
                    "${old.streamId}:$totalLength", "${audio.streamId}:${audio.contentLength}")
            }
            val spec = checkNotNull(request)
            val playbackHeaders = mergePlaybackHeaders(spec.httpRequestHeaders, audio.headers)
            request = spec.buildUpon().setUri(audio.url.toUri()).setHttpRequestHeaders(playbackHeaders).build()
            if (totalLength == C.LENGTH_UNSET.toLong() && audio.contentLength > 0) {
                totalLength = audio.contentLength
                chunkEnd = minOf(chunkEnd, totalLength)
            }
            return
        }
        if (status != null && status !in setOf(408, 429) && status !in 500..599) throw error
        if (retries >= MAX_RETRIES) throw error
        retries++
    }

    private fun closeUpstream(failure: IOException? = null) {
        val source = upstream
        upstream = null
        try {
            source?.close()
        } catch (error: IOException) {
            if (failure == null) throw error
            failure.addSuppressed(error)
        }
    }

    override fun getUri(): Uri? = if (stream == null) upstream?.uri else currentUri

    override fun getResponseHeaders(): Map<String, List<String>> =
        if (stream == null) upstream?.responseHeaders.orEmpty() else headers

    override fun close() {
        try {
            closeUpstream()
        } finally {
            request = null
            stream = null
            currentUri = null
            headers = emptyMap()
        }
    }

    companion object {
        const val CHUNK_SIZE = 512 * 1024L
        private const val MAX_RETRIES = 2
        private val contentRange = Regex("bytes (?:\\d+-\\d+|\\*)/(\\d+)", RegexOption.IGNORE_CASE)

        private fun responseTotal(headers: Map<String, List<String>>): Long? =
            headers.entries.firstOrNull { it.key.equals("Content-Range", true) }?.value
                ?.firstOrNull()?.trim()?.let { contentRange.matchEntire(it)?.groupValues?.get(1)?.toLongOrNull() }
    }
}
