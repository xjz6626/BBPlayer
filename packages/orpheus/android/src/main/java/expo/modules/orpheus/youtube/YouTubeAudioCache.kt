package expo.modules.orpheus.youtube

import java.io.IOException
import java.io.InterruptedIOException
import java.util.concurrent.ArrayBlockingQueue
import java.util.concurrent.CompletableFuture
import java.util.concurrent.ExecutionException
import java.util.concurrent.Executor
import java.util.concurrent.ThreadPoolExecutor
import java.util.concurrent.TimeUnit
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** One extraction per video, shared by playback and queued prefetches, without a global IO lock. */
internal class YouTubeAudioCache(
    private val loader: (String) -> YouTubeAudio,
    private val executor: Executor = sharedExecutor,
    private val clock: () -> Long = System::currentTimeMillis,
) {
    private data class Entry(val audio: YouTubeAudio, val expiresAt: Long)
    private class PendingLoad {
        val future = CompletableFuture<YouTubeAudio>()
        // Guarded by lock: foreground resolution can claim a queued prefetch exactly once.
        var started = false
    }

    private val lock = Any()
    private val entries = object : LinkedHashMap<String, Entry>(32, 0.75f, true) {
        override fun removeEldestEntry(eldest: MutableMap.MutableEntry<String, Entry>?) = size > 32
    }
    private val inFlight = mutableMapOf<String, PendingLoad>()

    fun resolve(videoId: String): YouTubeAudio {
        val pending: PendingLoad
        val owner: Boolean
        synchronized(lock) {
            cached(videoId)?.let { return it }
            pending = inFlight.getOrPut(videoId) { PendingLoad() }
            owner = !pending.started
            pending.started = true
        }
        // Do not wait for a queued prefetch to reach an executor thread.
        if (owner) load(videoId, pending)
        return try {
            pending.future.get()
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
        val pending = synchronized(lock) {
            if (cached(videoId) != null || videoId in inFlight) return
            PendingLoad().also { inFlight[videoId] = it }
        }
        try {
            executor.execute {
                val shouldLoad = synchronized(lock) {
                    if (inFlight[videoId] !== pending || pending.started) {
                        false
                    } else {
                        pending.started = true
                        true
                    }
                }
                // Skip invalidated requests and prefetches already claimed by playback.
                if (shouldLoad) load(videoId, pending)
            }
        } catch (error: RuntimeException) {
            val rejected = synchronized(lock) {
                if (inFlight[videoId] === pending && !pending.started) {
                    inFlight.remove(videoId)
                    true
                } else {
                    false
                }
            }
            // A foreground caller may have claimed this request during submission.
            if (rejected) pending.future.completeExceptionally(error)
        }
    }

    // Called only under lock. Expired entries are removed rather than returned by prefetch.
    private fun cached(videoId: String): YouTubeAudio? {
        val entry = entries[videoId] ?: return null
        if (entry.expiresAt > clock()) return entry.audio
        entries.remove(videoId)
        return null
    }

    private fun load(videoId: String, pending: PendingLoad) {
        try {
            val audio = loader(videoId)
            val expirySeconds = audio.url.toHttpUrlOrNull()?.queryParameter("expire")?.toLongOrNull()
            val expiry = expirySeconds?.takeIf { it in 0..Long.MAX_VALUE / 1000 }
                ?.times(1000)?.minus(60_000) ?: Long.MAX_VALUE
            synchronized(lock) {
                if (inFlight[videoId] === pending) {
                    entries[videoId] = Entry(audio, minOf(clock() + 600_000, expiry))
                    inFlight.remove(videoId)
                }
            }
            pending.future.complete(audio)
        } catch (error: Throwable) {
            synchronized(lock) { if (inFlight[videoId] === pending) inFlight.remove(videoId) }
            pending.future.completeExceptionally(error)
        }
    }

    companion object {
        private val sharedExecutor by lazy {
            // Prefetch is best-effort: cap both running and queued obsolete extractions.
            ThreadPoolExecutor(
                2, 2, 0L, TimeUnit.MILLISECONDS, ArrayBlockingQueue<Runnable>(2),
                { task -> Thread(task, "orpheus-youtube-prefetch").apply { isDaemon = true } },
                ThreadPoolExecutor.AbortPolicy(),
            )
        }
    }
}
