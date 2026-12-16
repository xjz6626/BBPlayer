import { Orpheus } from '@bbplayer/orpheus'
import { Platform } from 'react-native'

import type { VVDiscoverTag } from '@/features/vv/catalog'
import { interleaveTracks } from '@/features/vv/classifier'
import {
	collectionDiscoverShelves,
	sortDiscoverYouTubeTracks,
} from '@/features/vv/recommendationLogic'
import {
	toUnifiedBilibiliTrack,
	toUnifiedYouTubeTrack,
	type MusicSourceFilter,
} from '@/features/vv/types'
import { searchYouTubeMusicRich } from '@/features/youtube/api'
import type { YouTubeBrowsePage } from '@/features/youtube/types'
import { useYouTubeAccount } from '@/features/youtube/YouTubeAccountDialog'
import { useTracedInfiniteQuery } from '@/hooks/utils/useTracedQuery'
import { bilibiliApi } from '@/lib/api/bilibili/api'
import type { BilibiliSearchVideo } from '@/types/apis/bilibili'
import type { BilibiliTrack } from '@/types/core/media'
import { returnOrThrowAsync } from '@/utils/neverthrow-utils'
import { formatMMSSToSeconds } from '@/utils/time'

export type DiscoverOrder = 'totalrank' | 'click' | 'pubdate'

interface YouTubeSearchCursor {
	token: string | null
	fallback: boolean
}

interface DiscoverYouTubePage extends YouTubeBrowsePage {
	fallback: boolean
}

export function mapDiscoverBilibiliTrack(
	item: BilibiliSearchVideo,
): BilibiliTrack {
	const date = new Date(item.senddate * 1000)

	return {
		id: item.aid,
		source: 'bilibili',
		uniqueKey: `bilibili::${item.bvid}`,
		title: item.title.replace(/<[^>]*>/g, ''),
		coverUrl: item.pic.startsWith('//') ? `https:${item.pic}` : item.pic,
		duration: formatMMSSToSeconds(item.duration),
		createdAt: date,
		updatedAt: date,
		artist: {
			id: item.mid,
			name: item.author,
			source: 'bilibili',
			remoteId: String(item.mid),
			createdAt: date,
			updatedAt: date,
		},
		bilibiliMetadata: {
			bvid: item.bvid,
			cid: null,
			isMultiPage: false,
			videoIsValid: true,
		},
	}
}

export async function searchYouTubeTag(
	tag: VVDiscoverTag,
	cursor: YouTubeSearchCursor,
): Promise<DiscoverYouTubePage> {
	if (!cursor.fallback) {
		try {
			return {
				...(await searchYouTubeMusicRich(
					tag.youtubeQuery,
					undefined,
					cursor.token,
				)),
				fallback: false,
			}
		} catch {
			// Native search owns its own continuation namespace; restart on fallback.
		}
	}

	const page = await Orpheus.searchYouTubeMusic(
		tag.youtubeQuery,
		cursor.fallback ? cursor.token : null,
	)

	return {
		items: page.items.map((song) => ({ ...song, kind: 'song' })),
		shelves: [],
		chips: [],
		continuation: page.continuation,
		fallback: true,
	}
}

export function useVVTagDiscover(
	tag: VVDiscoverTag | undefined,
	order: DiscoverOrder,
	sourceFilter: MusicSourceFilter,
) {
	const { data: account } = useYouTubeAccount()
	const biliEnabled = !!tag && sourceFilter !== 'youtube'

	const youtubeEnabled =
		!!tag && sourceFilter !== 'bilibili' && Platform.OS === 'android'

	const bili = useTracedInfiniteQuery({
		span: { name: 'vv.discover.bilibili' },
		queryKey: ['vv', 'discover', tag, 'bilibili', order],
		queryFn: ({ pageParam, signal }) => {
			if (!tag) throw new Error('没有找到该主题')

			return returnOrThrowAsync(
				bilibiliApi.searchVideos({
					keyword: tag.bilibiliQuery,
					page: pageParam,
					tids: tag.bilibiliVocalZoneOnly ? 30 : undefined,
					order,
					signal,
				}),
			)
		},
		initialPageParam: 1,
		getNextPageParam: (last, pages, page) => {
			const seen = new Set(
				pages
					.slice(0, -1)
					.flatMap((entry) => entry.result.map((item) => item.bvid)),
			)

			return page < last.numPages &&
				last.result.some((item) => !seen.has(item.bvid))
				? page + 1
				: undefined
		},
		enabled: biliEnabled,
		staleTime: 5 * 60 * 1000,
	})

	const initialCursor: YouTubeSearchCursor = { token: null, fallback: false }

	const youtube = useTracedInfiniteQuery({
		span: { name: 'vv.discover.youtube' },
		queryKey: ['vv', 'discover', tag, 'youtube', account?.revision ?? 'guest'],
		queryFn: async ({ pageParam, signal }) => {
			if (!tag) throw new Error('没有找到该主题')
			signal.throwIfAborted()
			const page = await searchYouTubeTag(tag, pageParam)
			signal.throwIfAborted()

			return page
		},
		initialPageParam: initialCursor,
		getNextPageParam: (last, _pages, _param, params) =>
			last.continuation &&
			!params.some(
				(entry) =>
					entry.token === last.continuation && entry.fallback === last.fallback,
			)
				? { token: last.continuation, fallback: last.fallback }
				: undefined,
		enabled: youtubeEnabled && account !== undefined,
		staleTime: 5 * 60 * 1000,
	})

	const b = (bili.data?.pages ?? [])
		.flatMap((page) => page.result)
		.flatMap((item) => {
			const track = toUnifiedBilibiliTrack(mapDiscoverBilibiliTrack(item), {
				tid: Number(item.typeid),
			})

			return track.score > 0 ? [track] : []
		})

	const y = (youtube.data?.pages ?? [])
		.flatMap((page) => page.items)
		.flatMap((item) =>
			item.kind === 'song' ? [toUnifiedYouTubeTrack(item)] : [],
		)
		.filter((item) => item.score > 0)

	const tracks = interleaveTracks(
		sourceFilter === 'youtube' ? [] : b,
		sourceFilter === 'bilibili' ? [] : sortDiscoverYouTubeTracks(y, order),
	)

	return {
		tracks,
		youtubeShelves: collectionDiscoverShelves(
			(youtube.data?.pages ?? []).flatMap((page) => page.shelves),
		),
		isPending:
			tracks.length === 0 &&
			((biliEnabled && bili.isPending) ||
				(youtubeEnabled && youtube.isPending)),
		isError:
			tracks.length === 0 &&
			((biliEnabled && bili.isError) || (youtubeEnabled && youtube.isError)),
		isRefetching:
			(biliEnabled && bili.isRefetching) ||
			(youtubeEnabled && youtube.isRefetching),
		isFetchingNextPage: bili.isFetchingNextPage || youtube.isFetchingNextPage,
		hasNextPage:
			(biliEnabled && bili.hasNextPage) ||
			(youtubeEnabled && youtube.hasNextPage),
		refetch: () =>
			Promise.allSettled([
				...(biliEnabled ? [bili.refetch()] : []),
				...(youtubeEnabled && account !== undefined ? [youtube.refetch()] : []),
			]),
		fetchNextPage: () =>
			Promise.allSettled([
				...(biliEnabled && bili.hasNextPage && !bili.isFetching
					? [bili.fetchNextPage()]
					: []),
				...(youtubeEnabled &&
				account !== undefined &&
				youtube.hasNextPage &&
				!youtube.isFetching
					? [youtube.fetchNextPage()]
					: []),
			]),
	}
}
