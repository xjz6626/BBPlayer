import type { LyricLine } from '@bbplayer/splash'
import type { UnifiedTrack } from '@bbplayer/vv-core'
import type { ParsedLyrics } from '@shared/ipc'
import { queryOptions, skipToken } from '@tanstack/react-query'

export function lyricsQuery(track: UnifiedTrack | null | undefined) {
	return queryOptions({
		queryKey: ['lyrics', track?.uniqueKey, track],
		queryFn: track
			? () => window.vvplayer.lyrics.getForTrack(track)
			: skipToken,
		staleTime: Infinity,
	})
}

export const EMPTY_LYRICS: LyricLine[] = []

export function lyricTime(currentTime: number, lyrics?: ParsedLyrics) {
	return currentTime * 1000 + (lyrics?.offsetMs ?? 0)
}

export function activeLineIndex(lines: LyricLine[], timeMs: number) {
	let low = 0
	let high = lines.length

	while (low < high) {
		const middle = Math.floor((low + high) / 2)

		if (lines[middle].startTime <= timeMs) low = middle + 1
		else high = middle
	}

	return low - 1
}
