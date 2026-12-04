package expo.modules.orpheus.youtube

import android.net.Uri
import androidx.core.net.toUri
import androidx.annotation.OptIn
import androidx.media3.common.C
import androidx.media3.common.util.UnstableApi
import androidx.media3.datasource.DataSource
import androidx.media3.datasource.DataSourceException
import androidx.media3.datasource.DataSpec
import androidx.media3.datasource.HttpDataSource
import androidx.media3.datasource.TransferListener
import androidx.media3.datasource.okhttp.OkHttpDataSource
import expo.modules.orpheus.util.DownloadUtil.StreamMismatchException
import java.io.ByteArrayOutputStream
import java.io.IOException
import java.io.InterruptedIOException
import java.net.SocketTimeoutException
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE, sdk = [28])
@OptIn(UnstableApi::class)
class YouTubeChunkedDataSourceTest {
    private val chunk = YouTubeChunkedDataSource.CHUNK_SIZE.toInt()
    private val bytes = ByteArray(chunk * 3 + 791) { ((it * 31 + it / 257) % 251).toByte() }

    private fun spec(position: Long = 0, length: Long = C.LENGTH_UNSET.toLong(),
        knownLength: Long = bytes.size.toLong(), url: String = "https://cdn.googlevideo.com/audio?c=ANDROID") =
        DataSpec.Builder().setUri(url).setPosition(position).setLength(length).setKey("orpheus://youtube?videoId=MTXs3LIAE24")
            .setCustomData(YouTubeStreamSpec("MTXs3LIAE24", "251:original", knownLength)).build()

    private fun drain(source: DataSource): ByteArray {
        val result = ByteArrayOutputStream()
        val buffer = ByteArray(17_003)
        while (true) {
            val count = source.read(buffer, 3, buffer.size - 3)
            if (count == C.RESULT_END_OF_INPUT) break
            assertTrue("source must make progress", count > 0)
            result.write(buffer, 3, count)
        }
        assertEquals(0, source.read(buffer, 0, 0))
        return result.toByteArray()
    }

    @Test
    fun readsWholeStreamWithBoundedContiguousChunksAndForwardsListeners() {
        val factory = MemoryFactory()
        val source = YouTubeChunkedDataSource(factory)
        val listener = CountingListener()
        source.addTransferListener(listener)
        assertEquals(bytes.size.toLong(), source.open(spec()))
        assertArrayEquals(bytes, drain(source))
        assertEquals(listOf(0L, chunk.toLong(), chunk * 2L, chunk * 3L), factory.opens.map { it.position })
        assertEquals(listOf(chunk.toLong(), chunk.toLong(), chunk.toLong(), 791L), factory.opens.map { it.length })
        assertEquals("https://cdn.googlevideo.com/audio?c=ANDROID".toUri(), source.uri)
        assertEquals(factory.responseHeaders, source.responseHeaders)
        assertEquals(4, listener.starts)
        assertEquals(bytes.size, listener.bytesRead)
        source.close()
        assertEquals(listener.starts, listener.ends)
        assertNull(source.uri)
        assertTrue(source.responseHeaders.isEmpty())
        assertTrue(factory.sources.all { it.closed })
    }

    @Test
    fun seekHonorsOriginalPositionLengthAndRequestMetadataAcrossChunks() {
        val factory = MemoryFactory()
        val source = YouTubeChunkedDataSource(factory)
        val start = 123_457L
        val length = chunk + 93L
        val request = spec(start, length).buildUpon().setUriPositionOffset(11)
            .setHttpRequestHeaders(mapOf("User-Agent" to "client-agent", "X-Test" to "kept"))
            .setFlags(DataSpec.FLAG_ALLOW_CACHE_FRAGMENTATION).build()
        assertEquals(length, source.open(request))
        assertArrayEquals(bytes.copyOfRange(start.toInt(), (start + length).toInt()), drain(source))
        assertEquals(listOf(start, start + chunk), factory.opens.map { it.position })
        assertEquals(listOf(chunk.toLong(), 93L), factory.opens.map { it.length })
        factory.opens.forEach {
            assertEquals(request.key, it.key)
            assertEquals(request.httpRequestHeaders, it.httpRequestHeaders)
            assertEquals(request.uriPositionOffset, it.uriPositionOffset)
            assertEquals(request.flags, it.flags)
        }
        source.close()
    }

    @Test
    fun okhttpSendsBoundedHttpRangesWithOneMatchingUserAgent() {
        val requests = mutableListOf<okhttp3.Request>()
        val client = OkHttpClient.Builder().addInterceptor { chain ->
            val request = chain.request()
            requests.add(request)
            assertEquals(listOf("matching-client-agent"), request.headers.values("User-Agent"))
            val range = Regex("bytes=(\\d+)-(\\d+)").matchEntire(request.header("Range").orEmpty())!!
            val start = range.groupValues[1].toInt()
            val end = range.groupValues[2].toInt()
            assertTrue(end - start + 1 <= chunk)
            Response.Builder().request(request).protocol(Protocol.HTTP_2).code(206).message("Partial Content")
                .header("Content-Range", "bytes $start-$end/${bytes.size}")
                .body(bytes.copyOfRange(start, end + 1).toResponseBody()).build()
        }.build()
        val factory = OkHttpDataSource.Factory(client)
            .setDefaultRequestProperties(mapOf("User-Agent" to "default-browser-agent"))
        val source = YouTubeChunkedDataSource(factory)
        val headers = mapOf("User-Agent" to "matching-client-agent")
        source.open(spec().buildUpon().setHttpRequestHeaders(headers).build())
        assertArrayEquals(bytes, drain(source))
        assertEquals(4, requests.size)
        source.close()
        client.dispatcher.executorService.shutdown()
        client.connectionPool.evictAll()
    }

    @Test
    fun usesClenWhenExtractorLengthIsUnknown() {
        val factory = MemoryFactory(advertiseLength = false)
        val source = YouTubeChunkedDataSource(factory)
        assertEquals(bytes.size.toLong(), source.open(spec(knownLength = -1,
            url = "https://cdn.googlevideo.com/audio?clen=${bytes.size}")))
        assertArrayEquals(bytes, drain(source))
        assertEquals(791L, factory.opens.last().length)
        source.close()
    }

    @Test
    fun discoversUnknownLengthFromCaseInsensitiveContentRange() {
        val factory = MemoryFactory()
        val source = YouTubeChunkedDataSource(factory)
        assertEquals(bytes.size.toLong(), source.open(spec(knownLength = -1)))
        assertArrayEquals(bytes, drain(source))
        assertEquals(4, factory.opens.size)
        source.close()
    }

    @Test
    fun discoversLengthForBoundedSeekWithoutReadingPastItsEnd() {
        val factory = MemoryFactory()
        val source = YouTubeChunkedDataSource(factory)
        val start = bytes.size - 200L
        assertEquals(200L, source.open(spec(start, 600, knownLength = -1)))
        assertArrayEquals(bytes.takeLast(200).toByteArray(), drain(source))
        assertEquals(1, factory.opens.size)
        source.close()
    }

    @Test
    fun unknownLengthWithoutHeadersStopsAtShortFinalRange() {
        val factory = MemoryFactory(advertiseLength = false)
        val source = YouTubeChunkedDataSource(factory)
        assertEquals(-1L, source.open(spec(knownLength = -1)))
        assertArrayEquals(bytes, drain(source))
        assertTrue(factory.opens.all { it.length == chunk.toLong() })
        source.close()
    }

    @Test
    fun unknownLengthAtExactChunkBoundaryHandlesUnsatisfiedRange() {
        val factory = MemoryFactory(bytes.copyOf(chunk * 2), advertiseLength = false)
        val source = YouTubeChunkedDataSource(factory)
        source.open(spec(knownLength = -1))
        assertArrayEquals(bytes.copyOf(chunk * 2), drain(source))
        assertEquals(listOf(0L, chunk.toLong(), chunk * 2L), factory.opens.map { it.position })
        source.close()
    }

    @Test
    fun resumesAtExactByteAfterWrappedSocketTimeout() {
        val factory = MemoryFactory()
        factory.failRead = { _, read ->
            if (factory.opens.size == 2 && read >= 34_000) IOException("wrapped timeout", SocketTimeoutException()) else null
        }
        val source = YouTubeChunkedDataSource(factory)
        source.open(spec())
        assertArrayEquals(bytes, drain(source))
        assertEquals(chunk + 34_000L, factory.opens[2].position)
        assertEquals(chunk - 34_000L, factory.opens[2].length)
        source.close()
    }

    @Test
    fun retries503DuringNextChunkOpenWithoutDuplicatingBytes() {
        val factory = MemoryFactory()
        factory.failOpen = { request -> if (factory.opens.size == 2) httpError(503, request) else null }
        val source = YouTubeChunkedDataSource(factory)
        source.open(spec())
        assertArrayEquals(bytes, drain(source))
        val failed = factory.opens[1]
        val retry = factory.opens[2]
        assertEquals(failed.position, retry.position)
        assertEquals(failed.length, retry.length)
        assertEquals(failed.uri, retry.uri)
        assertEquals(failed.key, retry.key)
        source.close()
        assertTrue(factory.sources.all { it.closed })
    }

    @Test
    fun refreshesExpiredUrlMidReadAndResumesWithNewClientHeaders() {
        for (code in listOf(403, 410)) {
            val factory = MemoryFactory()
            factory.failRead = { request, read ->
                if (factory.opens.size == 1 && read >= 34_000) httpError(code, request) else null
            }
            var refreshes = 0
            val source = YouTubeChunkedDataSource(factory) { id ->
                assertEquals("MTXs3LIAE24", id)
                refreshes++
                YouTubeAudio("https://new.googlevideo.com/audio?c=IOS", "251:original", "opus", 128_000,
                    bytes.size.toLong(), mapOf("User-Agent" to "ios-agent"))
            }
            source.open(spec().buildUpon().setHttpRequestHeaders(mapOf("Origin" to "old-origin",
                "Referer" to "old-referer", "user-agent" to "old-agent", "X-Test" to "kept")).build())
            assertArrayEquals(bytes, drain(source))
            assertEquals(1, refreshes)
            assertEquals(34_000L, factory.opens[1].position)
            factory.opens.drop(1).forEach {
                assertEquals("new.googlevideo.com", it.uri.host)
                assertEquals(mapOf("User-Agent" to "ios-agent", "X-Test" to "kept"), it.httpRequestHeaders)
            }
            source.close()
        }
    }

    @Test
    fun refusesDifferentStreamOrLengthOnRefreshBeforeReadingAnyNewBytes() {
        for (audio in listOf(
            YouTubeAudio("https://new.googlevideo.com/audio", "140:original", "aac", 128_000, bytes.size.toLong()),
            YouTubeAudio("https://new.googlevideo.com/audio", "251:original", "opus", 128_000, bytes.size + 1L),
        )) {
            val factory = MemoryFactory()
            factory.failRead = { request, _ -> httpError(403, request) }
            val source = YouTubeChunkedDataSource(factory) { audio }
            source.open(spec())
            assertThrows(StreamMismatchException::class.java) { drain(source) }
            assertEquals(1, factory.opens.size)
            assertTrue(factory.sources.single().closed)
            source.close()
        }
    }

    @Test
    fun capsRetriesAtTwoAndRefreshAtOne() {
        for (status in listOf(408, 429, 500, 503, 403, 410)) {
            val factory = MemoryFactory()
            factory.failOpen = { request -> httpError(status, request) }
            var refreshes = 0
            val source = YouTubeChunkedDataSource(factory) {
                refreshes++
                YouTubeAudio("https://new.googlevideo.com/audio", "251:original", "opus", 128_000, bytes.size.toLong())
            }
            assertThrows(HttpDataSource.InvalidResponseCodeException::class.java) { source.open(spec()) }
            assertEquals(if (status in listOf(403, 410)) 2 else 3, factory.opens.size)
            assertEquals(if (status in listOf(403, 410)) 1 else 0, refreshes)
            assertTrue(factory.sources.all { it.closed })
            source.close()
        }
    }

    @Test
    fun readProgressDoesNotResetRetryBudgetInsideOneChunk() {
        val factory = MemoryFactory()
        factory.failRead = { _, read -> if (read > 0) SocketTimeoutException() else null }
        val source = YouTubeChunkedDataSource(factory)
        source.open(spec())
        assertThrows(SocketTimeoutException::class.java) { drain(source) }
        assertEquals(listOf(0L, 17_000L, 34_000L), factory.opens.map { it.position })
        source.close()
    }

    @Test
    fun doesNotRetryInterruptionOtherClientErrorsOrStreamMismatch() {
        for (error in listOf(InterruptedIOException("cancelled"), IOException("wrapped", InterruptedIOException()),
            httpError(404, spec()), StreamMismatchException("key", "old", "new"))) {
            val factory = MemoryFactory()
            factory.failOpen = { error }
            val source = YouTubeChunkedDataSource(factory)
            assertSame(error, assertThrows(IOException::class.java) { source.open(spec()) })
            assertEquals(1, factory.opens.size)
            assertTrue(factory.sources.single().closed)
            source.close()
        }
    }

    @Test
    fun doesNotRetryWhenThreadIsInterrupted() {
        val factory = MemoryFactory()
        factory.failOpen = { IOException("network failure") }
        val source = YouTubeChunkedDataSource(factory)
        Thread.currentThread().interrupt()
        try {
            assertThrows(IOException::class.java) { source.open(spec()) }
            assertTrue(Thread.currentThread().isInterrupted)
            assertEquals(1, factory.opens.size)
        } finally {
            Thread.interrupted()
            source.close()
        }
    }

    @Test
    fun doesNotMistakeTruncatedKnownLengthForSuccessfulEof() {
        val factory = MemoryFactory(bytes.copyOf(100))
        val source = YouTubeChunkedDataSource(factory)
        source.open(spec())
        assertThrows(IOException::class.java) { drain(source) }
        assertEquals(3, factory.opens.size)
        source.close()
    }

    @Test
    fun supportsEofSeekAndRejectsOutOfBoundsSeekWithoutNetwork() {
        val factory = MemoryFactory()
        val source = YouTubeChunkedDataSource(factory)
        assertEquals(0L, source.open(spec(position = bytes.size.toLong())))
        assertEquals(C.RESULT_END_OF_INPUT, source.read(ByteArray(1), 0, 1))
        source.close()
        assertThrows(DataSourceException::class.java) { source.open(spec(position = bytes.size + 1L)) }
        source.close()
        assertTrue(factory.opens.isEmpty())
    }

    @Test
    fun passesThroughNonYouTubeRequestsUnchangedAndCanBeReopened() {
        val factory = MemoryFactory()
        val source = YouTubeChunkedDataSource(
            DataSource.Factory { error("must not use YouTube's factory without YouTubeStreamSpec") }, factory,
        ) { fail("must not refresh another source"); error("unreachable") }
        val marker = Any()
        for (url in listOf("https://bilibili.com/audio", "https://cdn.googlevideo.com/audio")) {
            val request = DataSpec.Builder().setUri(url).setPosition(83).setCustomData(marker).build()
            assertEquals(bytes.size - 83L, source.open(request))
            assertSame(request, factory.opens.last())
            assertArrayEquals(bytes.copyOfRange(83, bytes.size), drain(source))
            assertEquals(url.toUri(), source.uri)
            source.close()
        }
        assertEquals(2, factory.opens.size)
    }

    private fun httpError(code: Int, spec: DataSpec, headers: Map<String, List<String>> = emptyMap()) =
        HttpDataSource.InvalidResponseCodeException(code, "test", null, headers, spec, ByteArray(0))

    private inner class MemoryFactory(
        private val data: ByteArray = bytes,
        private val advertiseLength: Boolean = true,
    ) : DataSource.Factory {
        val opens = mutableListOf<DataSpec>()
        val sources = mutableListOf<MemorySource>()
        var failOpen: (DataSpec) -> IOException? = { null }
        var failRead: (DataSpec, Int) -> IOException? = { _, _ -> null }
        val responseHeaders = mapOf("content-range" to listOf("bytes 0-${data.lastIndex}/${data.size}"))

        override fun createDataSource() = MemorySource().also { sources.add(it) }

        inner class MemorySource : DataSource {
            private lateinit var request: DataSpec
            private val listeners = mutableListOf<TransferListener>()
            private var read = 0
            private var limit = 0
            private var started = false
            var closed = false

            override fun addTransferListener(transferListener: TransferListener) { listeners.add(transferListener) }
            override fun open(dataSpec: DataSpec): Long {
                request = dataSpec
                opens.add(dataSpec)
                failOpen(dataSpec)?.let { throw it }
                if (dataSpec.position >= data.size && !advertiseLength) {
                    throw httpError(416, dataSpec, mapOf("Content-Range" to listOf("bytes */${data.size}")))
                }
                read = 0
                limit = minOf(data.size - dataSpec.position.toInt(),
                    if (dataSpec.length == -1L) Int.MAX_VALUE else dataSpec.length.toInt()).coerceAtLeast(0)
                started = true
                listeners.forEach { it.onTransferStart(this, dataSpec, true) }
                return limit.toLong()
            }
            override fun read(buffer: ByteArray, offset: Int, length: Int): Int {
                failRead(request, read)?.let { throw it }
                if (read == limit) return C.RESULT_END_OF_INPUT
                val count = minOf(length, limit - read)
                data.copyInto(buffer, offset, request.position.toInt() + read, request.position.toInt() + read + count)
                read += count
                listeners.forEach { it.onBytesTransferred(this, request, true, count) }
                return count
            }
            override fun getUri(): Uri = request.uri
            override fun getResponseHeaders() = if (advertiseLength) this@MemoryFactory.responseHeaders else emptyMap()
            override fun close() {
                assertFalse("must not close an upstream twice", closed)
                closed = true
                if (started) listeners.forEach { it.onTransferEnd(this, request, true) }
            }
        }
    }

    private class CountingListener : TransferListener {
        var starts = 0
        var ends = 0
        var bytesRead = 0
        override fun onTransferInitializing(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) = Unit
        override fun onTransferStart(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) { starts++ }
        override fun onBytesTransferred(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean, bytesTransferred: Int) {
            bytesRead += bytesTransferred
        }
        override fun onTransferEnd(source: DataSource, dataSpec: DataSpec, isNetwork: Boolean) { ends++ }
    }
}
