package expo.modules.orpheus.youtube

import java.io.IOException
import java.io.InterruptedIOException
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executor
import java.util.concurrent.Executors
import java.util.concurrent.RejectedExecutionException
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger
import org.junit.Assert.*
import org.junit.Test

class YouTubeAudioCacheTest {
    private fun audio(version: Int = 0, query: String = "") =
        YouTubeAudio("https://cdn.googlevideo.com/audio?v=$version$query", "251:original", "opus", 128_000)

    @Test
    fun resolvePreservesSpecificIoExceptionMessage() {
        val cache = YouTubeAudioCache({ throw IOException("specific failure") })
        val error = assertThrows(IOException::class.java) { cache.resolve("video") }
        assertEquals("specific failure", error.message)
    }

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
    fun playbackClaimsQueuedPrefetchWithoutWaitingForOlderRequests() {
        val tasks = mutableListOf<Runnable>()
        val loaded = mutableListOf<String>()
        val expected = audio()
        val cache = YouTubeAudioCache({ id ->
            loaded.add(id)
            expected
        }, Executor { tasks.add(it) })
        val playback = Executors.newSingleThreadExecutor()
        try {
            cache.prefetch("obsolete")
            cache.prefetch("next")
            assertSame(expected, playback.submit(Callable { cache.resolve("next") }).get(5, TimeUnit.SECONDS))
            assertEquals(listOf("next"), loaded)
            tasks.forEach { it.run() }
            assertEquals(listOf("next", "obsolete"), loaded)
            assertSame(expected, cache.resolve("next"))
        } finally {
            playback.shutdownNow()
        }
    }

    @Test
    fun invalidatedQueuedPrefetchDoesNotExtractOrReplaceNewGeneration() {
        val tasks = mutableListOf<Runnable>()
        val calls = AtomicInteger()
        val cache = YouTubeAudioCache({ audio(calls.incrementAndGet()) }, Executor { tasks.add(it) })
        cache.prefetch("video")
        cache.invalidate("video")
        cache.prefetch("video")
        tasks.first().run()
        assertEquals(0, calls.get())
        tasks.last().run()
        assertEquals(audio(1), cache.resolve("video"))
        assertEquals(1, calls.get())
    }

    @Test
    fun rejectedPrefetchSubmissionDoesNotFailForegroundClaim() {
        val submitting = CountDownLatch(1)
        val rejectSubmission = CountDownLatch(1)
        val started = CountDownLatch(1)
        val release = CountDownLatch(1)
        val calls = AtomicInteger()
        val expected = audio()
        val cache = YouTubeAudioCache({
            calls.incrementAndGet()
            started.countDown()
            assertTrue(release.await(5, TimeUnit.SECONDS))
            expected
        }, Executor {
            submitting.countDown()
            assertTrue(rejectSubmission.await(5, TimeUnit.SECONDS))
            throw RejectedExecutionException()
        })
        val pool = Executors.newFixedThreadPool(2)
        try {
            val prefetch = pool.submit { cache.prefetch("video") }
            assertTrue(submitting.await(5, TimeUnit.SECONDS))
            val playback = pool.submit(Callable { cache.resolve("video") })
            assertTrue(started.await(5, TimeUnit.SECONDS))
            rejectSubmission.countDown()
            prefetch.get(5, TimeUnit.SECONDS)
            release.countDown()
            assertSame(expected, playback.get(5, TimeUnit.SECONDS))
            assertSame(expected, cache.resolve("video"))
            assertEquals(1, calls.get())
        } finally {
            rejectSubmission.countDown()
            release.countDown()
            pool.shutdownNow()
        }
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
        val started = CountDownLatch(1)
        val release = CountDownLatch(1)
        val pool = Executors.newSingleThreadExecutor()
        val cache = YouTubeAudioCache({
            started.countDown()
            assertTrue(release.await(5, TimeUnit.SECONDS))
            audio()
        }, pool)
        try {
            cache.prefetch("video")
            assertTrue(started.await(5, TimeUnit.SECONDS))
            Thread.currentThread().interrupt()
            try {
                assertThrows(InterruptedIOException::class.java) { cache.resolve("video") }
                assertTrue(Thread.currentThread().isInterrupted)
            } finally {
                Thread.interrupted()
            }
            release.countDown()
            assertEquals(audio(), cache.resolve("video"))
        } finally {
            release.countDown()
            pool.shutdownNow()
        }
    }
}
