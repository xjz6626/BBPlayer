import { Orpheus } from '@bbplayer/orpheus'
import { Platform } from 'react-native'

import { normalizeTrackRadioQueueLength } from '@/constants/radioQueueLength'
import { getVVDiscoverTag } from '@/features/vv/catalog'
import {
	classifyVocalContent,
	interleaveTracks,
} from '@/features/vv/classifier'
import { searchYouTubeTag } from '@/features/vv/discover'
import { getRadioQueueSteps } from '@/features/vv/radioQueue'
import {
	getRecentRadioSeeds,
	pickWeightedSeeds,
	recordRecentRadioSeeds,
	sampleWeighted,
} from '@/features/vv/radioSeedSelector'
import {
	arrangeVVTracks,
	isBilibiliMusicVideo,
} from '@/features/vv/recommendationLogic'
import {
	getAllTimeRadioHistorySeeds,
	getLocalTasteProfile,
} from '@/features/vv/tasteProfile'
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
import {
	browseYouTubeMusic,
	getEditableYouTubePlaylists,
	getYouTubeAccount,
	getYouTubeRadio,
} from '@/features/youtube/api'
import type { YouTubeBrowsePage } from '@/features/youtube/types'
import useAppStore from '@/hooks/stores/useAppStore'
import { bilibiliApi } from '@/lib/api/bilibili/api'
import { getBilibiliMusicRecommendations } from '@/lib/services/bilibiliRecommendations'
import { getLatestWeeklyVocalRank } from '@/lib/services/weeklyVocalRank'
import type { Track } from '@/types/core/media'
import { mapBilibiliVideoDetailsToTrack } from '@/utils/bilibili-track'
import log from '@/utils/log'
import { returnOrThrowAsync } from '@/utils/neverthrow-utils'
import { addToQueue } from '@/utils/player'

const MAX_YOUTUBE_RADIO_PAGES = 4
const MAX_RADIO_SEED_ATTEMPTS = 3
const FAVORITE_PAGE_SIZE = 20

type RadioSource = UnifiedMusicTrack['source']

interface RadioOptions {
	limit?: number
}

export interface TrackRadioOptions extends RadioOptions {
	playNow?: boolean
	signal?: AbortSignal
}

async function getSimilarTracks(
	seed: UnifiedMusicTrack,
	limit: number,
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
		)
	}

	if (Platform.OS !== 'android') return []
	const videoId = seed.youtubeSong?.videoId

	if (!videoId) throw new Error('缺少 YouTube 曲目标识')
	let tracks: UnifiedMusicTrack[] = []
	let continuation: string | null = null

	for (let pageIndex = 0; pageIndex < MAX_YOUTUBE_RADIO_PAGES; pageIndex++) {
		const page = await getYouTubeRadio(videoId, continuation)
		signal?.throwIfAborted()

		const songs = page.items.flatMap((item) =>
			item.kind === 'song' &&
			item.videoId !== videoId &&
			!classifyVocalContent(item).isNoise
				? [toUnifiedYouTubeTrack(item)]
				: [],
		)

		tracks = interleaveTracks([], [...tracks, ...songs])
		continuation = page.continuation

		if (tracks.length >= limit || !continuation) break
	}

	return tracks
}

export async function startTrackRadio(
	seed: UnifiedMusicTrack | Track,
	options: TrackRadioOptions = {},
): Promise<void> {
	const limit = normalizeTrackRadioQueueLength(
		options.limit ?? useAppStore.getState().settings.trackRadioQueueLength,
	)

	const item = 'scene' in seed ? seed : unifyStoredTrack(seed)

	const related = (await getSimilarTracks(item, limit, options.signal)).slice(
		0,
		limit,
	)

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

function isCleanSeed(track: UnifiedMusicTrack) {
	return (
		track.score > 0 &&
		track.bilibiliTrack?.bilibiliMetadata.videoIsValid !== false
	)
}

function youtubeSongs(page: YouTubeBrowsePage) {
	return page.items.flatMap((item) =>
		item.kind === 'song' ? [toUnifiedYouTubeTrack(item)] : [],
	)
}

async function loadOptionalRadioTracks(
	source: RadioSource,
	load: () => Promise<UnifiedMusicTrack[]>,
) {
	try {
		return await load()
	} catch (error) {
		log.warning(
			'vv.radio.tracks_load_failed',
			{ 'radio.source': source },
			error,
		)

		return []
	}
}

async function getBilibiliFavoriteSeeds() {
	const state = useAppStore.getState()

	if (!state.hasBilibiliCookie()) return []

	const userMid =
		Number(state.bilibiliCookie?.DedeUserID) ||
		(await returnOrThrowAsync(bilibiliApi.getUserInfo())).mid

	const folders = await returnOrThrowAsync(
		bilibiliApi.getFavoritePlaylists({ userMid }),
	)

	const sampled = sampleWeighted(
		folders.flatMap(({ id, media_count }) =>
			media_count > 0
				? [{ value: { id, media_count }, weight: media_count }]
				: [],
		),
		6,
	)

	const pages = await Promise.all(
		sampled.map(({ id, media_count }) =>
			loadOptionalRadioTracks('bilibili', async () => {
				const pageCount = Math.ceil(media_count / FAVORITE_PAGE_SIZE)

				const page = await returnOrThrowAsync(
					bilibiliApi.getFavoriteListContents({
						favoriteId: id,
						pn: Math.floor(Math.random() * pageCount) + 1,
						pageSize: FAVORITE_PAGE_SIZE,
					}),
				)

				return (page.medias ?? []).flatMap((item) =>
					item.type === 2 && item.attr === 0 && item.bvid
						? [
								toUnifiedBilibiliTrack(
									mapBilibiliVideoDetailsToTrack({
										aid: item.id,
										bvid: item.bvid,
										title: item.title,
										pic: item.cover,
										duration: item.duration,
										pubdate: item.pubdate,
										owner: item.upper,
										cid: null,
									}),
								),
							]
						: [],
				)
			}),
		),
	)

	return pages.flat()
}

async function getYouTubeLibrarySeeds() {
	if (!(await getYouTubeAccount())) return []

	const [liked, playlistSongs] = await Promise.all([
		loadOptionalRadioTracks('youtube', async () =>
			youtubeSongs(await browseYouTubeMusic('VLLM', null)),
		),
		loadOptionalRadioTracks('youtube', async () => {
			const playlists = await getEditableYouTubePlaylists()
			const ids = [...new Set(playlists.map(({ browseId }) => browseId))]

			const sampled = sampleWeighted(
				ids.flatMap((id) => (id === 'VLLM' ? [] : [{ value: id, weight: 1 }])),
				2,
			)

			const pages = await Promise.all(
				sampled.map((id) =>
					loadOptionalRadioTracks('youtube', async () =>
						youtubeSongs(await browseYouTubeMusic(id, null)),
					),
				),
			)

			return pages.flat()
		}),
	])

	return [...liked, ...playlistSongs]
}

async function getPublicBilibiliSeeds() {
	const weekly = await loadOptionalRadioTracks('bilibili', async () => {
		const { sections } = await getLatestWeeklyVocalRank()

		return sections
			.flatMap((section) =>
				section.entries.flatMap((entry) =>
					entry.rank === 1 && entry.detail
						? [
								toUnifiedBilibiliTrack(
									mapBilibiliVideoDetailsToTrack(entry.detail),
									{ tid: 30 },
								),
							]
						: [],
				),
			)
			.filter(isCleanSeed)
	})

	if (weekly.length) return weekly

	return loadOptionalRadioTracks('bilibili', async () => {
		const items = await getBilibiliMusicRecommendations({ freshIndex: 1 })

		return items.map(({ detail }) =>
			toUnifiedBilibiliTrack(mapBilibiliVideoDetailsToTrack(detail), {
				tid: detail.tid,
				tid_v2: detail.tid_v2,
			}),
		)
	})
}

async function getPublicYouTubeSeeds(scene: VVScene) {
	const home = await loadOptionalRadioTracks('youtube', async () =>
		youtubeSongs(await browseYouTubeMusic('FEmusic_home', null)).filter(
			isCleanSeed,
		),
	)

	if (home.length) return home

	const tag = getVVDiscoverTag(
		scene === 'cn_vocaloid'
			? 'luotianyi'
			: scene === 'anime'
				? 'anisong'
				: 'vocaloid-jp',
	)

	if (!tag) return []

	return loadOptionalRadioTracks('youtube', async () =>
		youtubeSongs(await searchYouTubeTag(tag, { token: null, fallback: false })),
	)
}

async function getRadioSeedPool(
	source: RadioSource,
	scene: VVScene,
	fallbackSeeds: readonly UnifiedMusicTrack[],
) {
	if (source === 'youtube' && Platform.OS !== 'android') return []

	const [history, library] = await Promise.all([
		loadOptionalRadioTracks(source, async () =>
			(await getAllTimeRadioHistorySeeds(source)).map(unifyStoredTrack),
		),
		loadOptionalRadioTracks(
			source,
			source === 'bilibili' ? getBilibiliFavoriteSeeds : getYouTubeLibrarySeeds,
		),
	])

	const candidates = [
		...fallbackSeeds.filter((track) => track.source === source),
		...history,
		...library,
	].filter(isCleanSeed)

	if (candidates.length) return candidates

	const publicSeeds = await (source === 'bilibili'
		? getPublicBilibiliSeeds()
		: getPublicYouTubeSeeds(scene))

	return publicSeeds.filter(isCleanSeed)
}

async function getRadioRecommendations(
	seeds: readonly UnifiedMusicTrack[],
	limit: number,
) {
	for (const seed of seeds) {
		const tracks = await loadOptionalRadioTracks(seed.source, () =>
			getSimilarTracks(seed, limit),
		)

		if (tracks.length) return { seed, tracks }
	}

	return { seed: seeds[0], tracks: [] }
}

export async function startVVMixRadio(
	scene: VVScene,
	fallbackSeeds: readonly UnifiedMusicTrack[] = [],
	options: RadioOptions = {},
): Promise<void> {
	const limit =
		options.limit ?? useAppStore.getState().settings.radioQueueLength

	const [profile, bilibiliSeeds, youtubeSeeds] = await Promise.all([
		getLocalTasteProfile(),
		getRadioSeedPool('bilibili', scene, fallbackSeeds),
		getRadioSeedPool('youtube', scene, fallbackSeeds),
	])

	const selection = {
		scene,
		recentSeeds: getRecentRadioSeeds(),
		count: MAX_RADIO_SEED_ATTEMPTS,
	}

	const [bilibili, youtube] = await Promise.all([
		getRadioRecommendations(pickWeightedSeeds(bilibiliSeeds, selection), limit),
		getRadioRecommendations(pickWeightedSeeds(youtubeSeeds, selection), limit),
	])

	const mixed = interleaveTracks(
		arrangeVVTracks(bilibili.tracks, scene, 'bilibili', profile, limit),
		arrangeVVTracks(youtube.tracks, scene, 'youtube', profile, limit),
	)

	const radioSeeds = [bilibili.seed, youtube.seed].filter(
		(seed) => seed !== undefined,
	)

	const playable = (mixed.length ? mixed : radioSeeds).slice(0, limit)

	if (!playable.length)
		throw new Error('暂时无法开启 VV 漫游，请刷新发现页后重试')
	const tracks = await persistUnifiedTracks(playable)

	if (
		!tracks.length ||
		!(await addToQueue({
			tracks,
			clearQueue: true,
			playNow: true,
			playNext: false,
		}))
	)
		throw new Error('开启 VV 漫游失败')

	const sources = new Set(tracks.map((track) => track.source))
	recordRecentRadioSeeds(radioSeeds.filter((seed) => sources.has(seed.source)))
}
