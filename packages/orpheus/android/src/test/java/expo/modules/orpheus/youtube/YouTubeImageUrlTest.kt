package expo.modules.orpheus.youtube

import org.junit.Assert.*
import org.junit.Test

class YouTubeImageUrlTest {
    @Test
    fun upscalesGoogleImagesWithAspectRatioAndSuffixIntact() {
        val base = "https://lh3.googleusercontent.com/image"
        assertEquals("$base=w720-h720-l90-rj", YouTubeImageUrl.resolve("$base=w120-h120-l20-rj"))
        assertEquals("$base=w720-h405-l90-rj-p-k-no-nu", YouTubeImageUrl.resolve("$base=w320-h180-l90-rj-p-k-no-nu"))
        assertEquals("$base=s720-rj", YouTubeImageUrl.resolve("$base=s120-rj"))
        assertEquals("$base=w1080-h1080-rj", YouTubeImageUrl.resolve("$base=w1080-h1080-rj"))
        assertEquals("$base?size=w120-h120", YouTubeImageUrl.resolve("$base?size=w120-h120"))
        assertEquals("$base=s720-rj?size=w120-h120", YouTubeImageUrl.resolve("$base=s120-rj?size=w120-h120"))
        assertEquals("$base=s0-rj", YouTubeImageUrl.resolve("$base=s0-rj"))
        assertEquals("$base=w0-h120-rj", YouTubeImageUrl.resolve("$base=w0-h120-rj"))
        assertEquals("https://yt3.ggpht.com/image=s720", YouTubeImageUrl.resolve("http://yt3.ggpht.com/image=s120"))
    }

    @Test
    fun preservesSignedPathsAndUnrelatedHosts() {
        val base = "https://i.ytimg.com/vi/MTXs3LIAE24/"
        assertEquals("${base}hqdefault.jpg", YouTubeImageUrl.resolve("${base}mqdefault.jpg"))
        listOf("sqp=signature", "rs=signature", "x=1&rs=s").forEach { query ->
            val url = "${base}mqdefault.jpg?$query"
            assertEquals(url, YouTubeImageUrl.resolve(url))
        }
        assertEquals("https://i1.ytimg.com/vi_webp/id/hqdefault.webp", YouTubeImageUrl.resolve("https://i1.ytimg.com/vi_webp/id/default.webp"))
        assertEquals("https://example.com/image=s120", YouTubeImageUrl.resolve("https://example.com/image=s120"))
        assertEquals("https://lh3.googleusercontent.com.evil.test/image=s120", YouTubeImageUrl.resolve("https://lh3.googleusercontent.com.evil.test/image=s120"))
        assertNull(YouTubeImageUrl.resolve(null))
    }
}
