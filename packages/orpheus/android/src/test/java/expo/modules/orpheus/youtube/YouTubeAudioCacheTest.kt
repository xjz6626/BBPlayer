package expo.modules.orpheus.youtube

import java.io.IOException
import java.io.InterruptedIOException
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import org.junit.Assert.*
import org.junit.Test

class YouTubeAudioCacheTest {
    private fun audio(version: Int = 0, query: String = "") =
        YouTubeAudio("https://cdn.googlevideo.com/audio?v=$version$query", "251:original", "opus", 128_000)

    @Test
    fun concurrentPlaybackJoinsPrefetchAndOtherVideosCanResolveIndependently() {
        val started = CountDownLatch(1)
        val release = CountDownLatch(1)
        val calls = AtomicInteger()
        val pool = Executors.newFixedThreadPool(8)
        val expected = audio()
        val cache = YouTubeAudioCache({ id ->
            calls.incrementAndGet()
            if (id == "same") {
                started.countDown()
                assertTrue(release.await(5, TimeUnit.SECONDS))
            }
            expected
        }, pool)
        try {
            cache.prefetch("same")
            assertTrue(started.await(5, TimeUnit.SECONDS))
            repeat(10) { cache.prefetch("same") }
            assertSame(expected, cache.resolve("other"))
            val waiting = CountDownLatch(6)
            val results = (1..6).map { pool.submit(Callable {
                waiting.countDown()
                cache.resolve("same")
            }) }
            assertTrue(waiting.await(5, TimeUnit.SECONDS))
            assertEquals(2, calls.get())
            release.countDown()
            results.forEach { assertSame(expected, it.get(5, TimeUnit.SECONDS)) }
            assertSame(expected, cache.resolve("same"))
            assertEquals(2, calls.get())
        } finally {
            release.countDown()
            pool.shutdownNow()
        }
    }

    @Test
    fun reservesQueuedPrefetchSoRepeatedCallsScheduleOnlyOnceAndCacheHitsSkipWork() {
        val tasks = mutableListOf<Runnable>()
        val calls = AtomicInteger()
        val cache = YouTubeAudioCache({ audio(calls.incrementAndGet()) }, Executor { tasks.add(it) })
        repeat(5) { cache.prefetch("video") }
        assertEquals(1, tasks.size)
        tasks.single().run()
        val expected = cache.resolve("video")
        cache.prefetch("video")
        assertEquals(1, tasks.size)
        assertEquals(1, calls.get())
        cache.invalidate("video")
        assertNotEquals(expected.url, cache.resolve("video").url)
        assertEquals(2, calls.get())
    }

    @Test
    fun invalidatedInFlightResultCannotOverwriteNewGeneration() {
        val started = CountDownLatch(1)
        val release = CountDownLatch(1)
        val calls = AtomicInteger()
        val pool = Executors.newSingleThreadExecutor()
        val cache = YouTubeAudioCache({
            val version = calls.incrementAndGet()
            if (version == 1) {
                started.countDown()
                assertTrue(release.await(5, TimeUnit.SECONDS))
            }
            audio(version)
        }, pool)
        try {
            val old = pool.submit(Callable { cache.resolve("video") })
            assertTrue(started.await(5, TimeUnit.SECONDS))
            cache.invalidate("video")
            val refreshed = cache.resolve("video")
            assertEquals(audio(2), refreshed)
            release.countDown()
            assertEquals(audio(1), old.get(5, TimeUnit.SECONDS))
            assertSame(refreshed, cache.resolve("video"))
            assertEquals(2, calls.get())
        } finally {
            release.countDown()
            pool.shutdownNow()
        }
    }

    @Test
    fun prefetchFailureIsSilentAndPlaybackCanRetry() {
        val calls = AtomicInteger()
        val failure = IOException("extractor unavailable")
        val cache = YouTubeAudioCache({
            if (calls.incrementAndGet() <= 2) throw failure
            audio()
        }, Executor { it.run() })
        cache.prefetch("video")
        assertSame(failure, assertThrows(IOException::class.java) { cache.resolve("video") })
        assertEquals(audio(), cache.resolve("video"))
        assertEquals(3, calls.get())
    }

    @Test
    fun failedExecutorSubmissionDoesNotLeaveVideoPermanentlyInFlight() {
        val cache = YouTubeAudioCache({ audio() }, Executor { throw java.util.concurrent.RejectedExecutionException() })
        cache.prefetch("video")
        assertEquals(audio(), cache.resolve("video"))
    }

    @Test
    fun expiresAtTenMinutesOrOneMinuteBeforeSignedUrlExpiry() {
        var now = 1_000_000L
        var calls = 0
        val cache = YouTubeAudioCache({ audio(++calls, "&expire=1100") }, Executor { it.run() }, { now })
        val first = cache.resolve("signed")
        now += 39_999
        assertSame(first, cache.resolve("signed"))
        now++
        assertNotSame(first, cache.resolve("signed"))
        // A separate cache isolates the ten-minute TTL from the signed expiry.
        val ttlCache = YouTubeAudioCache({ audio(++calls) }, Executor { it.run() }, { now })
        val ttlAudio = ttlCache.resolve("video")
        now += 599_999
        assertSame(ttlAudio, ttlCache.resolve("video"))
        now++
        assertNotSame(ttlAudio, ttlCache.resolve("video"))
    }

    @Test
    fun boundedLruRetainsRecentlyReadEntries() {
        var calls = 0
        val cache = YouTubeAudioCache({ audio(++calls) })
        val first = cache.resolve("0")
        (1..31).forEach { cache.resolve(it.toString()) }
        assertSame(first, cache.resolve("0"))
        cache.resolve("32")
        assertSame(first, cache.resolve("0"))
        cache.resolve("1")
        assertEquals(34, calls)
    }

    @Test
    fun interruptingWaiterDoesNotCancelSharedExtraction() {
        val tasks = mutableListOf<Runnable>()
        val cache = YouTubeAudioCache({ audio() }, Executor { tasks.add(it) })
        cache.prefetch("video")
        Thread.currentThread().interrupt()
        try {
            assertThrows(InterruptedIOException::class.java) { cache.resolve("video") }
            assertTrue(Thread.currentThread().isInterrupted)
        } finally {
            Thread.interrupted()
        }
        tasks.single().run()
        assertEquals(audio(), cache.resolve("video"))
    }
}
