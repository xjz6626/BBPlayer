package expo.modules.orpheus.youtube

import java.io.IOException
import java.io.InterruptedIOException
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** One extraction per video, shared by playback and queued prefetches, without a global IO lock. */
internal class YouTubeAudioCache(
    private val loader: (String) -> YouTubeAudio,
    private val executor: Executor = sharedExecutor,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private data class Entry(val audio: YouTubeAudio, val expiresAt: Long)
    private val lock = Any()
    private val entries = object : LinkedHashMap<String, Entry>(32, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Entry>?) = size > 32
    }
    private val inFlight = mutableMapOf<String, CompletableFuture<YouTubeAudio>>()

    fun resolve(videoId: String): YouTubeAudio {
        val future: CompletableFuture<YouTubeAudio>
        val owner: Boolean
        synchronized(lock) {
            cached(videoId)?.let { return it }
            val existing = inFlight[videoId]
            owner = existing == null
            future = existing ?: CompletableFuture<YouTubeAudio>().also { inFlight[videoId] = it }
        }
        if (owner) load(videoId, future)
        return try {
            future.get()
        } catch (error: InterruptedException) {
            Thread.currentThread().interrupt()
            throw InterruptedIOException("YouTube audio resolution interrupted").apply { initCause(error) }
        } catch (error: ExecutionException) {
            val cause = error.cause ?: error
            when (cause) {
                is IOException -> throw cause
                is RuntimeException -> throw cause
                is Error -> throw cause
                else -> throw IOException("YouTube audio resolution failed", cause)
            }
        }
    }

    fun invalidate(videoId: String) = synchronized(lock) {
        entries.remove(videoId)
        // Existing waiters may finish, but that generation must never repopulate the cache.
        inFlight.remove(videoId)
        Unit
    }

    fun prefetch(videoId: String) {
        val future = synchronized(lock) {
            if (cached(videoId) != null || videoId in inFlight) return
            CompletableFuture<YouTubeAudio>().also { inFlight[videoId] = it }
        }
        try {
            executor.execute { load(videoId, future) }
        } catch (error: RuntimeException) {
            synchronized(lock) { if (inFlight[videoId] === future) inFlight.remove(videoId) }
            future.completeExceptionally(error)
        }
    }

    // Called only under lock. Expired entries are removed rather than returned by prefetch.
    private fun cached(videoId: String): YouTubeAudio? {
        val entry = entries[videoId] ?: return null
        if (entry.expiresAt > clock()) return entry.audio
        entries.remove(videoId)
        return null
    }

    private fun load(videoId: String, future: CompletableFuture<YouTubeAudio>) {
        try {
            val audio = loader(videoId)
            val expirySeconds = audio.url.toHttpUrlOrNull()?.queryParameter("expire")?.toLongOrNull()
            val expiry = expirySeconds?.takeIf { it in 0..Long.MAX_VALUE / 1000 }
                ?.times(1000)?.minus(60_000) ?: Long.MAX_VALUE
            synchronized(lock) {
                if (inFlight[videoId] === future) {
                    entries[videoId] = Entry(audio, minOf(clock() + 600_000, expiry))
                    inFlight.remove(videoId)
                }
            }
            future.complete(audio)
        } catch (error: Throwable) {
            synchronized(lock) { if (inFlight[videoId] === future) inFlight.remove(videoId) }
            future.completeExceptionally(error)
        }
    }

    companion object {
        private val sharedExecutor by lazy {
            Executors.newFixedThreadPool(2) { task ->
                Thread(task, "orpheus-youtube-prefetch").apply { isDaemon = true }
            }
        }
    }
}
