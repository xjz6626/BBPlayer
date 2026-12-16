import { array, at, object, objects, string, text } from './json.ts'
import type { YouTubeResponse } from './schema.ts'

const NOTE_ONLY = /^[♪♫\s]+$/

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
		const lines: string[] = []
		let hasLyrics = false

		for (const entry of array(node.timedLyricsData)) {
			const line = string(object(entry).lyricLine).trim()
			const rawTime = at(entry, 'cueRange', 'startTimeMilliseconds')

			if (
				!line ||
				(!Number.isFinite(rawTime) && !/^\d+$/.test(string(rawTime)))
			)
				continue

			const ms = Number(rawTime)

			if (!Number.isFinite(ms) || ms < 0) continue

			const centiseconds = Math.floor(ms / 10)
			const minutes = String(Math.floor(centiseconds / 6000)).padStart(2, '0')

			const seconds = String(Math.floor(centiseconds / 100) % 60).padStart(
				2,
				'0',
			)

			const fraction = String(centiseconds % 100).padStart(2, '0')

			lines.push(`[${minutes}:${seconds}.${fraction}]${line}`)
			hasLyrics ||= !NOTE_ONLY.test(line)
		}

		if (hasLyrics) return lines.join('\n')
	}

	return null
}

/** Preserve the verse boundaries when the renderer supplies plain text. */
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

		if (lines && !NOTE_ONLY.test(lines)) return lines
	}

	return null
}
