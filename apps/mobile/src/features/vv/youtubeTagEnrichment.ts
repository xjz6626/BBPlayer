import { useEffect, useSyncExternalStore } from 'react'
import { Platform } from 'react-native'

import { classifyVocalContent } from '@/features/vv/classifier'
import {
	extractMissingSingerTags,
	stripTrailingFeatSuffix,
	VIRTUAL_SINGERS,
	type SingerTagInput,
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

export function useYouTubeTrackSingerTags(
	videoId: string | undefined,
	title: string,
	artistName?: string,
	eager: boolean | 'visible' = true,
	metadata?: SingerTagInput,
) {
	useSyncExternalStore(youtubeTagCache.subscribe, youtubeTagCache.snapshot)
	const cached = videoId ? youtubeTagCache.get(videoId) : undefined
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

export function useEnrichYouTubeTrackTags(
	tracks: readonly UnifiedMusicTrack[],
): UnifiedMusicTrack[] {
	useSyncExternalStore(youtubeTagCache.subscribe, youtubeTagCache.snapshot)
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

	return tracks.map((track) => {
		const cached =
			track.youtubeSong && youtubeTagCache.get(track.youtubeSong.videoId)

		if (track.source !== 'youtube' || !cached || !track.youtubeSong)
			return track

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

		return {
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
	})
}
