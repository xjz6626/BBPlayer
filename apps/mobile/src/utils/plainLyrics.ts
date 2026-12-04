import type { LyricLine } from '@bbplayer/splash'

/** Display untimed verses independently, without inventing playback timestamps. */
export function plainLyricsToLines(lrc: string): LyricLine[] {
	return lrc
		.split(/\r?\n/)
		.map((line) => line.trim())
		.filter(Boolean)
		.map((content) => ({
			content,
			startTime: 0,
			endTime: 0,
			translations: [],
			spans: [],
			isDynamic: false,
		}))
}
