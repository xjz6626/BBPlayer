import { Orpheus } from '@bbplayer/orpheus'
import { Platform } from 'react-native'

import { getVVDiscoverTag } from '@/features/vv/catalog'
import {
	classifyVocalContent,
	interleaveTracks,
} from '@/features/vv/classifier'
import { searchYouTubeTag } from '@/features/vv/discover'
import { getRadioQueueSteps } from '@/features/vv/radioQueue'
import {
	arrangeVVTracks,
	isBilibiliMusicVideo,
} from '@/features/vv/recommendationLogic'
import { getLocalTasteProfile } from '@/features/vv/tasteProfile'
import {
	persistUnifiedTracks,
	unifyStoredTrack,
} from '@/features/vv/trackPersistence'
import {
	toUnifiedBilibiliTrack,
	toUnifiedYouTubeTrack,
	type UnifiedMusicTrack,
	type VVScene,
} from '@/features/vv/types'
import { browseYouTubeMusic, getYouTubeRadio } from '@/features/youtube/api'
import { bilibiliApi } from '@/lib/api/bilibili/api'
import { getBilibiliMusicRecommendations } from '@/lib/services/bilibiliRecommendations'
import { getLatestWeeklyVocalRank } from '@/lib/services/weeklyVocalRank'
import type { Track } from '@/types/core/media'
import { mapBilibiliVideoDetailsToTrack } from '@/utils/bilibili-track'
import { returnOrThrowAsync } from '@/utils/neverthrow-utils'
import { addToQueue } from '@/utils/player'

export interface TrackRadioOptions {
	playNow?: boolean
	signal?: AbortSignal
}

async function getSimilarTracks(
	seed: UnifiedMusicTrack,
	signal?: AbortSignal,
): Promise<UnifiedMusicTrack[]> {
	signal?.throwIfAborted()

	if (seed.source === 'bilibili') {
		const bvid = seed.bilibiliTrack?.bilibiliMetadata.bvid

		if (!bvid) throw new Error('缺少 B 站曲目标识')

		const related = await returnOrThrowAsync(
			bilibiliApi.getRelatedVideos({ bvid, signal }),
		)

		return interleaveTracks(
			related.flatMap((detail) =>
				detail.bvid !== bvid && isBilibiliMusicVideo(detail)
					? [
							toUnifiedBilibiliTrack(mapBilibiliVideoDetailsToTrack(detail), {
								tid: detail.tid,
								tid_v2: detail.tid_v2,
								tname: detail.tname_v2 ?? detail.tname,
							}),
						]
					: [],
			),
			[],
		).slice(0, 20)
	}

	if (Platform.OS !== 'android') return []
	const videoId = seed.youtubeSong?.videoId

	if (!videoId) throw new Error('缺少 YouTube 曲目标识')
	const page = await getYouTubeRadio(videoId)
	signal?.throwIfAborted()

	return interleaveTracks(
		[],
		page.items.flatMap((item) =>
			item.kind === 'song' &&
			item.videoId !== videoId &&
			!classifyVocalContent(item).isNoise
				? [toUnifiedYouTubeTrack(item)]
				: [],
		),
	).slice(0, 20)
}

export async function startTrackRadio(
	seed: UnifiedMusicTrack | Track,
	options: TrackRadioOptions = {},
): Promise<void> {
	const item = 'scene' in seed ? seed : unifyStoredTrack(seed)
	const related = await getSimilarTracks(item, options.signal)

	if (related.length === 0)
		throw new Error('暂时没有找到相似歌曲，请换一首试试')
	const tracks = await persistUnifiedTracks(related)
	options.signal?.throwIfAborted()
	const playNow = options.playNow ?? !(await Orpheus.getIsPlaying())

	const steps = getRadioQueueSteps(
		tracks,
		(await Orpheus.getQueueSize()) === 0,
		playNow,
	)

	for (const step of steps) {
		options.signal?.throwIfAborted()

		if (!(await addToQueue(step))) throw new Error('开启相似漫游失败')
	}
}

export async function startVVMixRadio(
	scene: VVScene,
	fallbackSeeds: readonly UnifiedMusicTrack[] = [],
): Promise<void> {
	const profile = await getLocalTasteProfile()

	const local = [
		...profile.recentBilibiliSeeds,
		...profile.recentYouTubeSeeds,
	].map(unifyStoredTrack)

	const candidates = arrangeVVTracks(
		[...local, ...fallbackSeeds],
		scene,
		'all',
		profile,
	)

	let bili = candidates.find((item) => item.source === 'bilibili')
	let youtube = candidates.find((item) => item.source === 'youtube')

	const fallbacks = await Promise.allSettled([
		!bili
			? getLatestWeeklyVocalRank().then((weekly) => {
					const first = weekly.sections
						.flatMap((section) => section.entries)
						.find((entry) => entry.rank === 1 && entry.detail)

					return first?.detail
						? toUnifiedBilibiliTrack(
								mapBilibiliVideoDetailsToTrack(first.detail),
								{ tid: 30 },
							)
						: undefined
				})
			: Promise.resolve(bili),
		!youtube && Platform.OS === 'android'
			? browseYouTubeMusic('FEmusic_home', null).then(async (page) => {
					const first = arrangeVVTracks(
						page.items.flatMap((item) =>
							item.kind === 'song' ? [toUnifiedYouTubeTrack(item)] : [],
						),
						scene,
						'youtube',
						profile,
					)[0]

					if (first) return first

					const tag = getVVDiscoverTag(
						scene === 'cn_vocaloid'
							? 'luotianyi'
							: scene === 'anime'
								? 'anisong'
								: 'vocaloid-jp',
					)

					if (!tag) return undefined

					const search = await searchYouTubeTag(tag, {
						token: null,
						fallback: false,
					})

					return arrangeVVTracks(
						search.items.flatMap((item) =>
							item.kind === 'song' ? [toUnifiedYouTubeTrack(item)] : [],
						),
						scene,
						'youtube',
						profile,
					)[0]
				})
			: Promise.resolve(youtube),
	])

	if (fallbacks[0].status === 'fulfilled') bili = fallbacks[0].value

	if (fallbacks[1].status === 'fulfilled') youtube = fallbacks[1].value

	if (!bili) {
		const publicFeed = await Promise.allSettled([
			getBilibiliMusicRecommendations({ freshIndex: 1 }),
		])

		if (publicFeed[0].status === 'fulfilled') {
			const first = publicFeed[0].value[0]?.detail

			if (first)
				bili = toUnifiedBilibiliTrack(mapBilibiliVideoDetailsToTrack(first), {
					tid: first.tid,
					tid_v2: first.tid_v2,
				})
		}
	}

	const seeds = [bili, youtube].flatMap((item) => (item ? [item] : []))

	const results = await Promise.allSettled(
		seeds.map((item) => getSimilarTracks(item)),
	)

	const related = results.flatMap((result) =>
		result.status === 'fulfilled' ? result.value : [],
	)

	const mixed = arrangeVVTracks(related, scene, 'all', profile)
	const playable = mixed.length ? mixed : seeds

	if (!playable.length)
		throw new Error('暂时无法开启 VV 漫游，请刷新发现页后重试')
	const tracks = await persistUnifiedTracks(playable)

	if (
		!(await addToQueue({
			tracks,
			clearQueue: true,
			playNow: true,
			playNext: false,
		}))
	)
		throw new Error('开启 VV 漫游失败')
}
