package expo.modules.orpheus.youtube

import androidx.core.net.toUri
import androidx.annotation.OptIn
import androidx.media3.common.util.UnstableApi
import expo.modules.orpheus.util.DownloadUtil
import org.junit.Assert.*
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.RobolectricTestRunner
import org.robolectric.annotation.Config

@RunWith(RobolectricTestRunner::class)
@Config(manifest = Config.NONE, sdk = [28])
@OptIn(UnstableApi::class)
class YouTubeCacheKeyTest {
    @Test
    fun youtubeCacheIdentityIgnoresBilibiliQualityPreferences() {
        val uri = "orpheus://youtube?videoId=MTXs3LIAE24".toUri()
        assertTrue(DownloadUtil.isYouTubeUri(uri))
        assertEquals(uri.toString(), DownloadUtil.playbackCacheKeyOf(uri))
        for (quality in listOf("high", "standard", "hires", "dolby")) {
            assertEquals(uri.toString(), DownloadUtil.playbackCacheKeyOf(uri.toString(), quality))
        }
        assertEquals(uri.toString(), DownloadUtil.downloadCacheKeyOf(uri))
    }

    @Test
    fun bilibiliStillUsesQualitySpecificPartitionsAndOtherHostsAreNotYoutube() {
        val uri = "orpheus://bilibili?bvid=BV123&cid=123"
        assertFalse(DownloadUtil.isYouTubeUri(uri.toUri()))
        assertFalse(DownloadUtil.isYouTubeUri("https://youtube.com/watch?v=MTXs3LIAE24".toUri()))
        assertEquals(uri, DownloadUtil.playbackCacheKeyOf(uri, "high"))
        assertEquals("$uri|q=hires", DownloadUtil.playbackCacheKeyOf(uri, "hires"))
        assertEquals("$uri|q=standard", DownloadUtil.playbackCacheKeyOf(uri, "standard"))
    }
}
