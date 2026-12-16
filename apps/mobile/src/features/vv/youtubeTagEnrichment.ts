import { useEffect, useMemo, useSyncExternalStore } from 'react'
import { Platform } from 'react-native'

import { classifyVocalContent } from '@/features/vv/classifier'
import {
	extractMissingSingerTags,
	stripTrailingFeatSuffix,
	VIRTUAL_SINGERS,
	type SingerTagInput,
	type YouTubePlayerTags,
} from '@/features/vv/singerTags'
import type { UnifiedMusicTrack } from '@/features/vv/types'
import { createYouTubeTagCache } from '@/features/vv/youtubeTagCache'
import { getYouTubeVideoTags } from '@/features/youtube/api'
import { mmkv } from '@/utils/mmkv-instance'

const CACHE_KEY = 'vv.yt.singerTags.v2'

export const youtubeTagCache = createYouTubeTagCache({
	read: () => mmkv.getString(CACHE_KEY),
	write: (value) => mmkv.set(CACHE_KEY, value),
	fetch: getYouTubeVideoTags,
})

const enrichedTracks = new WeakMap<
	UnifiedMusicTrack,
	{
		tags: YouTubePlayerTags
		track: UnifiedMusicTrack
	}
>()

function enrichTrack(
	track: UnifiedMusicTrack,
	cached: YouTubePlayerTags | undefined,
): UnifiedMusicTrack {
	if (track.source !== 'youtube' || !cached || !track.youtubeSong) return track
	const previous = enrichedTracks.get(track)

	if (previous?.tags === cached) return previous.track

	const youtubeSong = {
		...track.youtubeSong,
		sourceTitle: cached.title || track.youtubeSong.sourceTitle,
		keywords: [
			...new Set([...(track.youtubeSong.keywords ?? []), ...cached.keywords]),
		],
		description: cached.shortDescription || track.youtubeSong.description,
	}

	const classification = classifyVocalContent({
		...youtubeSong,
		keywords: [...youtubeSong.keywords, youtubeSong.sourceTitle ?? ''],
	})

	const enriched = {
		...track,
		youtubeSong,
		scene: classification.scene,
		score: classification.score,
		badges: [
			...new Set([
				...track.badges.filter(
					(badge) => !['中V', '日V', '动漫', 'MV'].includes(badge),
				),
				...classification.badges,
			]),
		],
	}

	enrichedTracks.set(track, { tags: cached, track: enriched })

	return enriched
}

export function useYouTubeTrackSingerTags(
	videoId: string | undefined,
	title: string,
	artistName?: string,
	eager: boolean | 'visible' = true,
	metadata?: SingerTagInput,
) {
	const cached = useSyncExternalStore(
		(listener) =>
			videoId ? youtubeTagCache.subscribe(videoId, listener) : () => {},
		() => (videoId ? youtubeTagCache.snapshot(videoId) : undefined),
	)

	const hasKeywords = !!metadata?.keywords?.length
	useEffect(() => {
		if (!eager || !videoId || cached || Platform.OS !== 'android') return

		if (eager === 'visible') {
			if (hasKeywords) return
			const timer = setTimeout(() => void youtubeTagCache.load(videoId), 150)

			return () => clearTimeout(timer)
		}

		void youtubeTagCache.load(videoId)
	}, [videoId, eager, cached, hasKeywords])

	return videoId
		? extractMissingSingerTags({
				...metadata,
				title,
				sourceTitle: cached?.title || metadata?.sourceTitle,
				artistName: artistName || cached?.author,
				keywords: [...(metadata?.keywords ?? []), ...(cached?.keywords ?? [])],
				description: cached?.shortDescription || metadata?.description,
			})
		: []
}

function createTrackTagStore(tracks: readonly UnifiedMusicTrack[]) {
	// This adapter owns a stable aggregate snapshot for just this list. Returning
	// a new array from getSnapshot on every read would loop useSyncExternalStore.
	const ids = tracks.map((track) =>
		track.source === 'youtube' ? track.youtubeSong?.videoId : undefined,
	)

	let snapshot: (YouTubePlayerTags | undefined)[] = []

	return {
		subscribe: (listener: () => void) => {
			const unsubscribes = [...new Set(ids)].flatMap((id) =>
				id ? [youtubeTagCache.subscribe(id, listener)] : [],
			)

			return () => {
				for (const unsubscribe of unsubscribes) unsubscribe()
			}
		},
		getSnapshot: () => {
			const next = ids.map((id) =>
				id ? youtubeTagCache.snapshot(id) : undefined,
			)

			if (
				next.length !== snapshot.length ||
				next.some((tags, index) => tags !== snapshot[index])
			)
				snapshot = next

			return snapshot
		},
	}
}

export function useEnrichYouTubeTrackTags(
	tracks: readonly UnifiedMusicTrack[],
): UnifiedMusicTrack[] {
	const store = useMemo(() => createTrackTagStore(tracks), [tracks])

	const snapshots = useSyncExternalStore(store.subscribe, store.getSnapshot)
	useEffect(() => {
		if (Platform.OS !== 'android') return

		const candidates = tracks.slice(0, 8).flatMap((track) => {
			const id = track.youtubeSong?.videoId

			return track.source === 'youtube' &&
				id &&
				!youtubeTagCache.get(id) &&
				!VIRTUAL_SINGERS.some((singer) =>
					singer.aliases.test(stripTrailingFeatSuffix(track.title)),
				)
				? [id]
				: []
		})

		for (const id of candidates) void youtubeTagCache.load(id)
	}, [tracks])

	return tracks.map((track, index) => enrichTrack(track, snapshots[index]))
}
