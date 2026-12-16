import { useQuery } from '@tanstack/react-query'
import { useEffect } from 'react'

import {
	activeLineIndex,
	EMPTY_LYRICS,
	lyricsQuery,
	lyricTime,
} from '@/hooks/useLyrics'
import { reportOverlayError } from '@/hooks/useLyricsOverlay'
import {
	playerStore,
	selectCurrentTrack,
	usePlayerStore,
} from '@/stores/usePlayerStore'

export function useLyricsSync(visible: boolean) {
	const track = usePlayerStore(selectCurrentTrack)
	const { data: lyrics, error } = useQuery(lyricsQuery(track))

	useEffect(() => {
		if (visible && error) reportOverlayError(error)
	}, [error, visible])

	useEffect(() => {
		const lines = lyrics?.lines ?? EMPTY_LYRICS
		let frame = 0

		function publish() {
			frame = 0
			const state = playerStore.getState()

			if (selectCurrentTrack(state) !== track) return

			const { currentTime, isPlaying } = state
			const timeMs = lyricTime(currentTime, lyrics)
			const index = activeLineIndex(lines, timeMs)
			const activeLine = lines[index] ?? null

			void window.vvplayer.overlay
				.pushPlayback({
					track,
					activeLine,
					activeWordSpans:
						activeLine?.spans.filter(
							(span) => span.startTime <= timeMs && timeMs < span.endTime,
						) ?? [],
					nextLine: lines[index + 1] ?? null,
					currentTime,
					currentTimeMs: currentTime * 1000,
					lyricTimeMs: timeMs,
					isPlaying,
				})
				.catch(reportOverlayError)
		}

		publish()

		if (!visible) return

		const unsubscribe = playerStore.subscribe((state, previous) => {
			if (
				frame ||
				(state.currentTime === previous.currentTime &&
					state.isPlaying === previous.isPlaying)
			)
				return

			frame = requestAnimationFrame(publish)
		})

		return () => {
			cancelAnimationFrame(frame)
			unsubscribe()
		}
	}, [lyrics, track, visible])
}
