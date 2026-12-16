import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useMemo } from 'react'
import { Platform } from 'react-native'

import {
	fetchYouTubeDynamicPageWith,
	getNextDynamicCursor,
	interleaveFollowedCreators,
	mapBilibiliDynamicEntry,
	mergeDynamicFeeds,
	resolveDynamicSources,
	type YouTubeDynamicOptions,
} from '@/features/vv/dynamicFeedLogic'
import type {
	DynamicSourceTab,
	UnifiedFollowedCreator,
} from '@/features/vv/dynamicModels'
import {
	browseYouTubeMusic,
	getSubscribedArtistList,
	getYouTubeNewReleases,
	youtubeCloudKey,
} from '@/features/youtube/api'
import type { SubscribedArtistList } from '@/features/youtube/types'
import { useYouTubeAccount } from '@/features/youtube/YouTubeAccountDialog'
import {
	useBilibiliDynamicFeed,
	useBilibiliFollowings,
} from '@/hooks/queries/bilibili/dynamic'
import { usePersonalInformation } from '@/hooks/queries/bilibili/user'
import useAppStore from '@/hooks/stores/useAppStore'
import {
	useTracedInfiniteQuery,
	useTracedQuery,
} from '@/hooks/utils/useTracedQuery'
import { resolveBilibiliImageUrl } from '@/utils/imageUrl'

export type {
	DynamicSourceTab,
	UnifiedDynamicEntry,
	UnifiedFollowedCreator,
} from '@/features/vv/dynamicModels'

export {
	TARGET_ITEMS_PER_PAGE,
	MAX_AUTO_FETCH_PAGES,
	mapBilibiliDynamicEntry,
	mergeDynamicFeeds,
} from '@/features/vv/dynamicFeedLogic'

export function fetchYouTubeDynamicPage(
	options: YouTubeDynamicOptions,
	loadSubscribedArtists?: () => Promise<SubscribedArtistList>,
) {
	return fetchYouTubeDynamicPageWith(
		{
			browse: browseYouTubeMusic,
			newReleases: () => getYouTubeNewReleases(null),
			subscribedArtists:
				loadSubscribedArtists ??
				(() =>
					getSubscribedArtistList(
						options.signal ?? new AbortController().signal,
					)),
		},
		options,
	)
}

function getSubscribedArtistQueryOptions(queryKey: QueryKey) {
	return {
		queryKey,
		queryFn: ({ signal }: { signal: AbortSignal }) =>
			getSubscribedArtistList(signal),
		staleTime: 5 * 60 * 1000,
	}
}

export function useVVUnifiedDynamicFeed(
	requestedSource: DynamicSourceTab,
	requestedCreator: UnifiedFollowedCreator | undefined,
	filterNoise: boolean,
) {
	const queryClient = useQueryClient()
	const { data: account, isPending: accountPending } = useYouTubeAccount()
	const hasBilibili = useAppStore((state) => state.hasBilibiliCookie())
	const hasYouTube = Platform.OS === 'android' && !!account

	const {
		source,
		selectedCreator: creator,
		bEnabled,
		yEnabled,
		requiresLogin,
	} = resolveDynamicSources(
		requestedSource,
		requestedCreator,
		{ bilibili: hasBilibili, youtube: hasYouTube },
		Platform.OS === 'android',
	)

	const personal = usePersonalInformation(bEnabled)

	const followings = useBilibiliFollowings(
		bEnabled ? personal.data?.mid : undefined,
	)

	const bili = useBilibiliDynamicFeed(creator?.bilibiliMid, bEnabled)

	const artistKey = [
		...youtubeCloudKey,
		'subscribed-artists',
		account?.revision ?? 'guest',
	]

	const artistQueryOptions = getSubscribedArtistQueryOptions(artistKey)

	const artists = useTracedQuery({
		...artistQueryOptions,
		span: { name: 'vv.dynamic.followed_artists' },
		enabled: yEnabled,
	})

	const youtube = useTracedInfiniteQuery({
		span: { name: 'vv.dynamic.youtube_feed' },
		queryKey: [
			...youtubeCloudKey,
			'vv.dynamic',
			account?.revision ?? 'guest',
			creator,
			filterNoise,
			artistKey,
		],
		queryFn: ({ pageParam, signal }) =>
			fetchYouTubeDynamicPage(
				{
					cursor: pageParam,
					creator,
					filterNoise,
					signal,
				},
				() =>
					queryClient.fetchQuery(getSubscribedArtistQueryOptions(artistKey)),
			),
		// SAFETY: null starts the first page; all subsequent cursors are strings.
		initialPageParam: null as string | null,
		getNextPageParam: getNextDynamicCursor,
		enabled: yEnabled,
		staleTime: 60 * 1000,
		retry: 1,
	})

	const creators = useMemo(() => {
		const b: UnifiedFollowedCreator[] =
			hasBilibili && source !== 'youtube'
				? (followings.data?.pages ?? []).flatMap((page) =>
						(page.list ?? []).map((user) => ({
							key: `bilibili::${user.mid}`,
							source: 'bilibili',
							id: String(user.mid),
							name: user.uname,
							avatarUrl: resolveBilibiliImageUrl(user.face, 160) ?? null,
							bilibiliMid: user.mid,
						})),
					)
				: []

		const y: UnifiedFollowedCreator[] =
			hasYouTube && source !== 'bilibili'
				? (artists.data?.artists ?? []).map((artist) => ({
						key: `youtube::${artist.browseId}`,
						source: 'youtube',
						id: artist.browseId,
						name: artist.title,
						avatarUrl: artist.coverUrl,
						youtubeBrowseId: artist.browseId,
					}))
				: []

		return interleaveFollowedCreators(b, y)
	}, [hasBilibili, hasYouTube, source, followings.data, artists.data])

	const items = useMemo(() => {
		const b = bEnabled
			? (bili.data?.pages ?? [])
					.flatMap((page) => page.items)
					.flatMap((item) => {
						const entry = mapBilibiliDynamicEntry(item, { filterNoise })

						return entry ? [entry] : []
					})
			: []

		const y = yEnabled
			? (youtube.data?.pages ?? []).flatMap((page) => page.items)
			: []

		return mergeDynamicFeeds(b, y)
	}, [bEnabled, yEnabled, bili.data, youtube.data, filterNoise])

	const refreshYouTube = async () => {
		await queryClient.invalidateQueries({
			queryKey: artistKey,
			exact: true,
			refetchType: 'none',
		})
		await Promise.all([artists.refetch(), youtube.refetch()])
	}

	const refetch = () =>
		Promise.allSettled([
			...(bEnabled ? [bili.refetch()] : []),
			...(yEnabled ? [refreshYouTube()] : []),
			...(bEnabled ? [personal.refetch()] : []),
			...(bEnabled && personal.data?.mid ? [followings.refetch()] : []),
		])

	const fetchNextPage = () =>
		Promise.allSettled([
			...(bEnabled && bili.hasNextPage && !bili.isFetching
				? [bili.fetchNextPage()]
				: []),
			...(yEnabled && youtube.hasNextPage && !youtube.isFetching
				? [youtube.fetchNextPage()]
				: []),
		])

	const errors: string[] = []

	if (bEnabled && bili.error) errors.push(`Bilibili：${bili.error.message}`)

	const artistError = creator?.source === 'youtube' ? null : artists.error

	if (yEnabled && (youtube.error || artistError))
		errors.push(`YouTube Music：${(youtube.error ?? artistError)?.message}`)

	return {
		items,
		creators,
		hasBilibili,
		hasYouTube,
		requiresLogin,
		selectedCreator: creator,
		errors,
		accountPending: Platform.OS === 'android' && accountPending,
		isPending:
			items.length === 0 &&
			((bEnabled && bili.isPending) ||
				(yEnabled &&
					(creator?.source === 'youtube'
						? youtube.isPending
						: artists.isPending || (!artists.isError && youtube.isPending)))),
		isFetchingNextPage:
			(bEnabled && bili.isFetchingNextPage) ||
			(yEnabled && youtube.isFetchingNextPage),
		hasNextPage:
			(bEnabled && bili.hasNextPage) || (yEnabled && youtube.hasNextPage),
		hasNextFollowingPage:
			hasBilibili && source !== 'youtube' && followings.hasNextPage,
		isFetchingNextFollowingPage: bEnabled && followings.isFetchingNextPage,
		fetchNextFollowingPage: () => {
			if (bEnabled && followings.hasNextPage && !followings.isFetching)
				void followings.fetchNextPage()
		},
		refetch,
		fetchNextPage,
	}
}
