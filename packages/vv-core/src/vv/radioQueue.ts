import {
	DEFAULT_RADIO_QUEUE_LENGTH,
	normalizeRadioQueueLength,
} from '../constants/radioQueueLength.ts'
import type { UnifiedTrack, VVScene } from '../types/media.ts'

import { interleaveTracks } from './classifier.ts'
import { arrangeVVTracks, type VVTasteProfile } from './recommendationLogic.ts'

export function composeRadioQueue(
	bilibiliTracks: readonly UnifiedTrack[],
	youtubeTracks: readonly UnifiedTrack[],
	seeds: readonly UnifiedTrack[],
	scene: VVScene,
	profile: VVTasteProfile,
	length = DEFAULT_RADIO_QUEUE_LENGTH,
): UnifiedTrack[] {
	const limit = normalizeRadioQueueLength(length)

	const mixed = interleaveTracks(
		arrangeVVTracks(bilibiliTracks, scene, 'bilibili', profile, limit),
		arrangeVVTracks(youtubeTracks, scene, 'youtube', profile, limit),
	)

	const playable = mixed.length
		? mixed
		: interleaveTracks(
				seeds.filter(
					(track) =>
						track.score > 0 &&
						track.bilibiliTrack?.bilibiliMetadata.videoIsValid !== false,
				),
				[],
			)

	return playable.slice(0, limit)
}

export interface RadioQueueStep<T> {
	tracks: T[]
	clearQueue: false
	playNext: boolean
	playNow: boolean
	startFromKey?: string
}

/** The playback session accepts exactly one track per playNext call. */
export function getRadioQueueSteps<T extends Pick<UnifiedTrack, 'uniqueKey'>>(
	tracks: readonly T[],
	queueEmpty: boolean,
	playNow: boolean,
): RadioQueueStep<T>[] {
	if (!tracks.length) return []

	if (queueEmpty)
		return [
			{ tracks: [...tracks], clearQueue: false, playNext: false, playNow },
		]

	const steps: RadioQueueStep<T>[] = tracks.toReversed().map((track) => ({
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
