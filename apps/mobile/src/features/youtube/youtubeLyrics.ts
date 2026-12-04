import { array, at, object, objects, string, text } from './json'
import type { YouTubeResponse } from './schema'

export function extractYouTubeLyricsBrowseId(
	response: YouTubeResponse,
): string | null {
	for (const node of objects(response)) {
		const id = string(node.browseId)

		if (id.startsWith('MPLYt')) return id
	}

	return null
}

export function parseYouTubeTimedLyricsToLrc(
	response: YouTubeResponse,
): string | null {
	for (const node of objects(response)) {
		const lines = array(node.timedLyricsData).flatMap((entry) => {
			const line = string(object(entry).lyricLine).trim()
			const rawTime = at(entry, 'cueRange', 'startTimeMilliseconds')

			/* oxlint-disable anti-slop/no-runtime-typeof -- Decode numeric timings at the external renderer boundary. */
			if (
				typeof rawTime !== 'number' &&
				(typeof rawTime !== 'string' || !/^\d+$/.test(rawTime))
			)
				return []
			/* oxlint-enable anti-slop/no-runtime-typeof */

			const ms = Number(rawTime)

			if (!line || !Number.isFinite(ms) || ms < 0) return []
			const centiseconds = Math.floor(ms / 10)
			const minutes = String(Math.floor(centiseconds / 6000)).padStart(2, '0')

			const seconds = String(Math.floor(centiseconds / 100) % 60).padStart(
				2,
				'0',
			)

			const fraction = String(centiseconds % 100).padStart(2, '0')

			return [{ line, lrc: `[${minutes}:${seconds}.${fraction}]${line}` }]
		})

		// An interlude is useful within a song, but music-note-only responses aren't lyrics.
		if (lines.some(({ line }) => !/^[♪♫\s]+$/.test(line)))
			return lines.map(({ lrc }) => lrc).join('\n')
	}

	return null
}

/** Untimed text stays untimed: duplicate zero timestamps would merge verses as translations. */
export function parseYouTubePlainLyricsToLrc(
	response: YouTubeResponse,
): string | null {
	for (const node of objects(response)) {
		const description = text(
			at(node, 'musicDescriptionShelfRenderer', 'description'),
		)

		const lines = description
			.split(/\r?\n/)
			.map((line) => line.trim())
			.join('\n')
			.trim()

		if (lines && !/^[♪♫\s]+$/.test(lines)) return lines
	}

	return null
}
