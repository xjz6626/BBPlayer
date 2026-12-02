import { useMemo } from 'react'
import { Platform } from 'react-native'

import { getVVDiscoverTag } from '@/features/vv/catalog'
import { searchYouTubeTag } from '@/features/vv/discover'
import {
	arrangeVVTracks,
	needsSceneRecall,
} from '@/features/vv/recommendationLogic'
import {
	EMPTY_TASTE_PROFILE,
	useLocalTasteProfile,
} from '@/features/vv/tasteProfile'
import {
	toUnifiedBilibiliTrack,
	toUnifiedYouTubeTrack,
	type MusicSourceFilter,
	type VVScene,
} from '@/features/vv/types'
import {
	browseYouTubeMusic,
	getYouTubeNewReleases,
} from '@/features/youtube/api'
import { youtubeCloudKey } from '@/features/youtube/keys'
import { useYouTubeAccount } from '@/features/youtube/YouTubeAccountDialog'
import { useBilibiliMusicRecommendations } from '@/hooks/queries/bilibili/recommendation'
import { weeklyVocalRankQueryKey } from '@/hooks/queries/bilibili/weekly'
import {
	useTracedInfiniteQuery,
	useTracedQuery,
} from '@/hooks/utils/useTracedQuery'
import {
	getLatestWeeklyVocalRank,
	type WeeklyRankData,
} from '@/lib/services/weeklyVocalRank'
import { mapBilibiliVideoDetailsToTrack } from '@/utils/bilibili-track'

export {
	arrangeVVTracks,
	scoreVVTrack,
	isBilibiliFeedCandidate,
} from '@/features/vv/recommendationLogic'

export function getWeeklyTracks(weekly?: WeeklyRankData) {
	return (weekly?.sections ?? [])
		.flatMap((section) => section.entries)
		.flatMap((entry) => {
			if (!entry.detail || entry.type !== 'rank') return []

			return [
				{
					rank: entry.rank ?? Infinity,
					track: toUnifiedBilibiliTrack(
						mapBilibiliVideoDetailsToTrack(entry.detail),
						{ tid: 30 },
					),
				},
			]
		})
		.sort((a, b) => a.rank - b.rank)
		.map((entry) => entry.track)
}

export function useVVWeeklyRank(enabled = true) {
	return useTracedQuery({
		span: { name: 'vv.weekly.discover' },
		queryKey: weeklyVocalRankQueryKey,
		queryFn: ({ signal }) => getLatestWeeklyVocalRank({ signal }),
		enabled,
		staleTime: 30 * 60 * 1000,
	})
}

function useYouTubeDiscoverPages(
	browseId: 'FEmusic_home' | 'FEmusic_new_releases',
	enabled: boolean,
) {
	const { data: account } = useYouTubeAccount()

	return useTracedInfiniteQuery({
		span: { name: 'vv.youtube.discover' },
		queryKey: [
			...youtubeCloudKey,
			'vv.discover',
			browseId,
			account?.revision ?? 'guest',
		],
		queryFn: async ({ pageParam, signal }) => {
			signal.throwIfAborted()

			const page =
				browseId === 'FEmusic_home'
					? await browseYouTubeMusic(browseId, pageParam)
					: await getYouTubeNewReleases(pageParam)

			signal.throwIfAborted()

			return page
		},
		// SAFETY: null starts the first page; subsequent params are continuation strings.
		initialPageParam: null as string | null,
		getNextPageParam: (last, _pages, _param, params) =>
			last.continuation && !params.includes(last.continuation)
				? last.continuation
				: undefined,
		enabled: enabled && Platform.OS === 'android',
		staleTime: 5 * 60 * 1000,
	})
}

export function useVVRecommendationsInfinite(
	scene: VVScene,
	sourceFilter: MusicSourceFilter,
) {
	const biliEnabled = sourceFilter !== 'youtube'

	const youtubeEnabled =
		sourceFilter !== 'bilibili' && Platform.OS === 'android'

	const bili = useBilibiliMusicRecommendations(biliEnabled)
	const home = useYouTubeDiscoverPages('FEmusic_home', youtubeEnabled)

	const releases = useYouTubeDiscoverPages(
		'FEmusic_new_releases',
		youtubeEnabled,
	)

	const taste = useLocalTasteProfile()

	const weekly = useVVWeeklyRank(
		biliEnabled && (scene === 'all' || scene === 'cn_vocaloid'),
	)

	const profile = taste.data ?? EMPTY_TASTE_PROFILE

	const pages = useMemo(
		() => [...(home.data?.pages ?? []), ...(releases.data?.pages ?? [])],
		[home.data, releases.data],
	)

	const { data: account } = useYouTubeAccount()

	const fallbackTag = getVVDiscoverTag(
		profile.topTagIds.find((id) => {
			const tag = getVVDiscoverTag(id)

			return scene === 'all'
				? tag?.scene !== 'cn_vocaloid'
				: tag?.scene === scene
		}) ??
			(scene === 'cn_vocaloid'
				? 'luotianyi'
				: scene === 'anime'
					? 'anisong'
					: 'vocaloid-jp'),
	)

	const needsFallback =
		youtubeEnabled &&
		!home.isPending &&
		!releases.isPending &&
		needsSceneRecall(
			pages
				.flatMap((page) => page.items)
				.flatMap((item) =>
					item.kind === 'song' ? [toUnifiedYouTubeTrack(item)] : [],
				),
			scene,
		)

	const fallback = useTracedQuery({
		span: { name: 'vv.youtube.cold_start' },
		queryKey: [
			...youtubeCloudKey,
			'vv.cold-start',
			fallbackTag,
			account?.revision ?? 'guest',
		],
		queryFn: async ({ signal }) => {
			if (!fallbackTag) throw new Error('没有可用的发现主题')
			signal.throwIfAborted()

			const result = await searchYouTubeTag(fallbackTag, {
				token: null,
				fallback: false,
			})

			signal.throwIfAborted()

			return result
		},
		enabled: needsFallback,
		staleTime: 5 * 60 * 1000,
	})

	const tracks = useMemo(() => {
		const b = (bili.data?.pages ?? []).flat().map((item) => {
			const track = toUnifiedBilibiliTrack(
				mapBilibiliVideoDetailsToTrack(item.detail),
				{
					tid: item.detail.tid,
					tid_v2: item.detail.tid_v2,
					tname: item.detail.tname_v2 ?? item.detail.tname,
				},
			)

			return {
				...track,
				badges: Array.from(new Set([...track.badges, ...item.badges])),
			}
		})

		const y = [...pages, ...(fallback.data ? [fallback.data] : [])]
			.flatMap((page) => page.items)
			.flatMap((item) =>
				item.kind === 'song' ? [toUnifiedYouTubeTrack(item)] : [],
			)

		return arrangeVVTracks(
			[...b, ...getWeeklyTracks(weekly.data), ...y],
			scene,
			sourceFilter,
			profile,
		)
	}, [
		bili.data,
		weekly.data,
		pages,
		fallback.data,
		scene,
		sourceFilter,
		profile,
	])

	const youtubeShelves = useMemo(
		() => pages.flatMap((page) => page.shelves),
		[pages],
	)

	const refetch = () =>
		Promise.allSettled([
			...(biliEnabled ? [bili.refetch()] : []),
			...(biliEnabled && (scene === 'all' || scene === 'cn_vocaloid')
				? [weekly.refetch()]
				: []),
			...(youtubeEnabled ? [home.refetch(), releases.refetch()] : []),
			...(needsFallback ? [fallback.refetch()] : []),
			taste.refetch(),
		])

	const fetchNextPage = () =>
		Promise.allSettled([
			...(biliEnabled && bili.hasNextPage && !bili.isFetching
				? [bili.fetchNextPage()]
				: []),
			...(youtubeEnabled && home.hasNextPage && !home.isFetching
				? [home.fetchNextPage()]
				: []),
			...(youtubeEnabled && releases.hasNextPage && !releases.isFetching
				? [releases.fetchNextPage()]
				: []),
		])

	return {
		tracks,
		youtubeShelves,
		isPending:
			tracks.length === 0 &&
			((biliEnabled && bili.isPending) ||
				(youtubeEnabled &&
					(home.isPending ||
						releases.isPending ||
						(needsFallback && fallback.isPending)))),
		isError:
			tracks.length === 0 &&
			((biliEnabled && bili.isError) ||
				(youtubeEnabled &&
					(home.isError || releases.isError || fallback.isError))),
		isRefetching:
			(biliEnabled && bili.isRefetching) ||
			(youtubeEnabled && (home.isRefetching || releases.isRefetching)),
		isFetchingNextPage:
			(biliEnabled && bili.isFetchingNextPage) ||
			(youtubeEnabled &&
				(home.isFetchingNextPage || releases.isFetchingNextPage)),
		hasNextPage:
			(biliEnabled && bili.hasNextPage) ||
			(youtubeEnabled && (home.hasNextPage || releases.hasNextPage)),
		refetch,
		fetchNextPage,
	}
}

export function useVVDiscoverFeed(
	scene: VVScene,
	sourceFilter: MusicSourceFilter,
) {
	const feed = useVVRecommendationsInfinite(scene, sourceFilter)

	return {
		tracks: feed.tracks.slice(0, 20),
		youtubeShelves: feed.youtubeShelves,
		isPending: feed.isPending,
		isError: feed.isError,
		refetch: feed.refetch,
	}
}
