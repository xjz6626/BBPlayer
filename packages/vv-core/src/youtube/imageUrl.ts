/** Upgrade only known thumbnail hosts; signed ytimg paths must stay byte-for-byte intact. */
export function resolveYouTubeImageUrl(
	url: string | null | undefined,
	targetSize = 720,
): string | null | undefined {
	if (!url) return url
	const secure = url.replace(/^http:\/\//i, 'https://')

	const size =
		Number.isFinite(targetSize) && targetSize > 0 ? Math.ceil(targetSize) : 720

	if (
		/^https:\/\/(?:lh\d+|yt\d+)\.(?:googleusercontent\.com|ggpht\.com)\//i.test(
			secure,
		)
	) {
		const split = secure.search(/[?#]/)
		const path = split < 0 ? secure : secure.slice(0, split)
		const query = split < 0 ? '' : secure.slice(split)

		const upgraded = path
			.replace(
				/=w(\d+)-h(\d+)([^?&#]*)/,
				(original, width: string, height: string, suffix: string) => {
					const w = Number(width)
					const h = Number(height)

					if (w <= 0 || h <= 0 || Math.max(w, h) >= size) return original
					const scale = size / Math.max(w, h)

					return `=w${Math.max(1, Math.round(w * scale))}-h${Math.max(1, Math.round(h * scale))}${suffix.replace(/-l(\d+)/, (_quality, level: string) => `-l${Math.max(90, Number(level))}`)}`
				},
			)
			.replace(/=s(\d+)([^?&#]*)/, (original, value: string, suffix: string) =>
				Number(value) > 0 && Number(value) < size
					? `=s${size}${suffix.replace(/-l(\d+)/, (_quality, level: string) => `-l${Math.max(90, Number(level))}`)}`
					: original,
			)

		return upgraded + query
	}

	if (
		/^https:\/\/(?:i\d*\.ytimg\.com|img\.youtube\.com)\/vi(?:_webp)?\//i.test(
			secure,
		) &&
		!/[?&](?:sqp|rs)=/i.test(secure)
	) {
		return secure.replace(
			/(\/vi(?:_webp)?\/[^/]+\/)(?:default|mqdefault)(\.(?:jpg|webp))(?=$|[?#])/i,
			'$1hqdefault$2',
		)
	}

	return secure
}
