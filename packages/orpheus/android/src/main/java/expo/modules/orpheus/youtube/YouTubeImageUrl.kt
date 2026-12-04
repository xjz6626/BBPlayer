package expo.modules.orpheus.youtube

import kotlin.math.max
import kotlin.math.roundToInt

/** Same host/signature safeguards as the JS cover resolver, for NewPipe and notifications. */
internal object YouTubeImageUrl {
    private val google = Regex("^https://(?:lh\\d+|yt\\d+)\\.(?:googleusercontent\\.com|ggpht\\.com)/", RegexOption.IGNORE_CASE)
    private val dimensions = Regex("=w(\\d+)-h(\\d+)([^?&#]*)")
    private val square = Regex("=s(\\d+)([^?&#]*)")
    private val quality = Regex("-l(\\d+)")
    private val ytimg = Regex("^https://(?:i\\d*\\.ytimg\\.com|img\\.youtube\\.com)/vi(?:_webp)?/", RegexOption.IGNORE_CASE)
    private val signed = Regex("[?&](?:sqp|rs)=", RegexOption.IGNORE_CASE)
    private val small = Regex("(/vi(?:_webp)?/[^/]+/)(?:default|mqdefault)(\\.(?:jpg|webp))(?=$|[?#])", RegexOption.IGNORE_CASE)

    private fun suffix(value: String) = quality.replace(value) { "-l${max(90, it.groupValues[1].toIntOrNull() ?: 90)}" }

    fun resolve(url: String?, targetSize: Int = 720): String? {
        if (url == null) return null
        val secure = url.replace(Regex("^http://", RegexOption.IGNORE_CASE), "https://")
        val target = targetSize.takeIf { it > 0 } ?: 720
        if (google.containsMatchIn(secure)) {
            val split = secure.indexOfFirst { it == '?' || it == '#' }
            val path = if (split < 0) secure else secure.substring(0, split)
            val query = if (split < 0) "" else secure.substring(split)
            val sized = dimensions.replace(path) { match ->
                val w = match.groupValues[1].toDoubleOrNull() ?: 0.0
                val h = match.groupValues[2].toDoubleOrNull() ?: 0.0
                if (w <= 0 || h <= 0 || max(w, h) >= target) match.value
                else "=w${max(1, (w * target / max(w, h)).roundToInt())}-h${max(1, (h * target / max(w, h)).roundToInt())}${suffix(match.groupValues[3])}"
            }
            val upgraded = square.replace(sized) { match ->
                val size = match.groupValues[1].toDoubleOrNull() ?: 0.0
                if (size > 0 && size < target) "=s$target${suffix(match.groupValues[2])}" else match.value
            }
            return upgraded + query
        }
        return if (ytimg.containsMatchIn(secure) && !signed.containsMatchIn(secure)) small.replace(secure, "$1hqdefault$2") else secure
    }
}
