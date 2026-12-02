import type { Track } from '@/types/core/media'
import type { addToQueue } from '@/utils/player'

/** The playback session accepts exactly one track per playNext call. */
export function getRadioQueueSteps(
	tracks: readonly Track[],
	queueEmpty: boolean,
	playNow: boolean,
): Parameters<typeof addToQueue>[0][] {
	if (!tracks.length) return []

	if (queueEmpty)
		return [
			{ tracks: [...tracks], clearQueue: false, playNext: false, playNow },
		]

	const steps: Parameters<typeof addToQueue>[0][] = tracks
		.toReversed()
		.map((track) => ({
			tracks: [track],
			clearQueue: false,
			playNext: true,
			playNow: false,
		}))

	if (playNow)
		steps.push({
			tracks: [tracks[0]],
			clearQueue: false,
			playNext: false,
			playNow: true,
			startFromKey: tracks[0].uniqueKey,
		})

	return steps
}
