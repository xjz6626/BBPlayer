import { LegendList } from '@legendapp/list/react-native'
import { useEffect, useState } from 'react'
import { Platform, ScrollView, StyleSheet, View } from 'react-native'
import { Button, Text, TouchableRipple } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import ThemedRefreshControl from '@/components/theme/ThemedRefreshControl'
import { TrackMenuButton } from '@/features/playlist/remote/components/TrackMenuButton'
import { UnifiedTrackRow } from '@/features/vv/components/UnifiedTrackRow'
import { VVFilterChip } from '@/features/vv/components/VVFilterChip'
import { toUnifiedYouTubeTrack } from '@/features/vv/types'
import { useUnifiedTrackActions } from '@/features/vv/useUnifiedTrackActions'
import { useEnrichYouTubeTrackTags } from '@/features/vv/youtubeTagEnrichment'
import { AddSongToYouTubePlaylistModal } from '@/features/youtube/AddSongToYouTubePlaylistModal'
import {
	browseYouTubeMusic,
	getSubscribedArtists,
	saveYouTubeCollection,
	youtubeCloudKey,
} from '@/features/youtube/api'
import { CreateYouTubePlaylistDialog } from '@/features/youtube/CreateYouTubePlaylistDialog'
import {
	isSubscribedMusicUpload,
	youtubeItemKey,
} from '@/features/youtube/parsers'
import { useYouTubeMusicSearch } from '@/features/youtube/search'
import type {
	YouTubeCollectionItem,
	YouTubeItem,
	YouTubeSongItem,
} from '@/features/youtube/types'
import {
	useYouTubeAccount,
	YouTubeAccountDialog,
} from '@/features/youtube/YouTubeAccountDialog'
import { openYouTubeCollection } from '@/features/youtube/YouTubeCollectionShelf'
import {
	useTracedInfiniteQuery,
	useTracedMutation,
	useTracedQuery,
} from '@/hooks/utils/useTracedQuery'
import { queryClient } from '@/lib/config/queryClient'
import { toastAndLogError } from '@/utils/error-handling'
import toast from '@/utils/toast'

const LIBRARY = [
	{ id: 'VLLM', label: '喜欢的歌曲' },
	{ id: 'FEmusic_liked_playlists', label: '歌单' },
	{ id: 'FEmusic_liked_albums', label: '专辑' },
	{ id: 'FEmusic_library_corpus_artists', label: '关注歌手' },
]

export interface YouTubeLibraryViewProps {
	mode?:
		| 'favorites'
		| 'artists'
		| 'recommendations'
		| 'subscriptions'
		| 'search'
	query?: string
	inline?: boolean
	preview?: number
	title?: string
	onMore?: () => void
}

const firstPage = (): string | null => null

export function YouTubeLibraryView({
	mode = 'favorites',
	query = '',
	inline = false,
	preview,
	title,
	onMore,
}: YouTubeLibraryViewProps) {
	const insets = useSafeAreaInsets()
	const accountQuery = useYouTubeAccount()
	const account = accountQuery.data
	const [library, setLibrary] = useState('VLLM')
	const [accountVisible, setAccountVisible] = useState(false)
	const [expanded, setExpanded] = useState(false)
	const [createVisible, setCreateVisible] = useState(false)
	const [manualRefreshing, setManualRefreshing] = useState(false)
	const [pendingSong, setPendingSong] = useState<YouTubeSongItem | null>(null)

	const browseId =
		mode === 'favorites'
			? library
			: mode === 'artists'
				? 'FEmusic_library_corpus_artists'
				: mode === 'subscriptions'
					? 'FEsubscriptions'
					: 'FEmusic_home'

	const needsAccount = mode !== 'search' && mode !== 'recommendations'

	useEffect(() => {
		setPendingSong(null)
	}, [account?.revision])

	const artists = useTracedQuery({
		span: { name: 'youtube.subscriptions.artists' },
		queryKey: [
			...youtubeCloudKey,
			account?.revision ?? 'guest',
			'subscribed-artists',
		],
		queryFn: ({ signal }) => getSubscribedArtists(signal),
		enabled: mode === 'subscriptions' && !!account,
		staleTime: 5 * 60 * 1000,
		meta: { silent: true },
	})

	const browse = useTracedInfiniteQuery({
		span: { name: 'youtube.library.browse' },
		queryKey: [...youtubeCloudKey, account?.revision ?? 'guest', browseId],
		queryFn: async ({ pageParam, signal }) => {
			const page = await browseYouTubeMusic(browseId, pageParam)
			signal.throwIfAborted()

			return page
		},
		initialPageParam: firstPage(),
		getNextPageParam: (page, _pages, _param, params) =>
			page.continuation && !params.includes(page.continuation)
				? page.continuation
				: undefined,
		enabled:
			Platform.OS === 'android' &&
			mode !== 'search' &&
			!accountQuery.isPending &&
			(!needsAccount || !!account) &&
			(mode !== 'subscriptions' || !!artists.data),
		staleTime: 2 * 60 * 1000,
		retry: 1,
		meta: { silent: true },
	})

	const search = useYouTubeMusicSearch(mode === 'search' ? query : '')
	const feed = mode === 'search' ? search : browse

	const actions = useUnifiedTrackActions({
		onAddToYouTubePlaylist: (track) => {
			if (!account) {
				setAccountVisible(true)

				return
			}

			setPendingSong(track.youtubeSong ?? null)
		},
	})

	const collectionMutation = useTracedMutation({
		span: { name: 'youtube.library.save_collection' },
		mutationFn: async ({
			item,
			saved,
		}: {
			item: YouTubeCollectionItem
			saved: boolean
		}) => {
			await saveYouTubeCollection(item, saved)
			await queryClient.invalidateQueries({ queryKey: youtubeCloudKey })
		},
		onSuccess: () => toast.success('已更新 YouTube Music 收藏'),
		onError: (error) =>
			toastAndLogError('更新收藏失败', error, 'YouTube.Library'),
	})

	const items = Array.from(
		new Map(
			(feed.data?.pages.flatMap((page) => page.items) ?? []).map((item) => [
				youtubeItemKey(item),
				item,
			]),
		).values(),
	).filter((item) => {
		if (mode === 'favorites') {
			const expected =
				library === 'VLLM'
					? 'song'
					: library === 'FEmusic_liked_playlists'
						? 'playlist'
						: library === 'FEmusic_liked_albums'
							? 'album'
							: 'artist'

			if (item.kind !== expected) return false
		}

		if (mode === 'artists' && item.kind !== 'artist') return false

		return (
			mode !== 'subscriptions' ||
			(item.kind === 'song' &&
				!!artists.data &&
				isSubscribedMusicUpload(item, artists.data))
		)
	})

	const enrichedTracks = useEnrichYouTubeTrackTags(
		items.flatMap((item) =>
			item.kind === 'song'
				? [
						toUnifiedYouTubeTrack(
							browseId === 'VLLM' ? { ...item, likeStatus: 'LIKE' } : item,
						),
					]
				: [],
		),
	)

	const trackMap = new Map(
		enrichedTracks.map((track) => [track.uniqueKey, track]),
	)

	const visibleItems = preview && !expanded ? items.slice(0, preview) : items

	const renderItem = (item: YouTubeItem) => {
		if (item.kind === 'song') {
			const track =
				trackMap.get(`youtube::${item.videoId}`) ??
				toUnifiedYouTubeTrack(
					browseId === 'VLLM' ? { ...item, likeStatus: 'LIKE' } : item,
				)

			return (
				<UnifiedTrackRow
					key={youtubeItemKey(item)}
					item={track}
					onPress={(song) => {
						void actions.playNow(song).catch(() => undefined)
					}}
					menuItems={actions.buildMenuItems(track)}
				/>
			)
		}

		const saved = mode === 'favorites' || mode === 'artists'

		return (
			<View
				key={youtubeItemKey(item)}
				style={styles.row}
			>
				<TouchableRipple
					style={styles.touchable}
					onPress={() => openYouTubeCollection(item)}
					accessibilityRole='button'
					accessibilityLabel={`打开 ${item.title}`}
				>
					<View style={styles.metadata}>
						<CoverWithPlaceHolder
							id={item.browseId}
							title={item.title}
							cover={item.coverUrl}
							size={64}
						/>
						<View style={styles.text}>
							<Text
								variant='titleSmall'
								numberOfLines={2}
							>
								{item.title}
							</Text>
							<Text
								variant='bodySmall'
								numberOfLines={1}
							>
								{item.subtitle ||
									(item.kind === 'artist'
										? '歌手'
										: item.kind === 'album'
											? '专辑'
											: '歌单')}
							</Text>
						</View>
					</View>
				</TouchableRipple>
				{!item.owned && (
					<TrackMenuButton
						accessibilityLabel={`${item.title}的更多操作`}
						menuItems={[
							{
								title:
									item.kind === 'artist'
										? saved
											? '取消关注歌手'
											: '关注歌手'
										: saved
											? '取消收藏'
											: '收藏到 YouTube Music',
								onPress: () => {
									if (!account) {
										setAccountVisible(true)

										return
									}

									collectionMutation.mutate({ item, saved: !saved })
								},
							},
						]}
					/>
				)}
			</View>
		)
	}

	const footer = feed.isFetchingNextPage ? (
		<ActivityIndicator />
	) : feed.hasNextPage ? (
		<Button onPress={() => void feed.fetchNextPage()}>
			{feed.isFetchNextPageError ? '加载失败，点击重试' : '加载更多'}
		</Button>
	) : null

	const failed = feed.isError || (mode === 'subscriptions' && artists.isError)

	const retry = () => {
		if (mode === 'subscriptions') void artists.refetch()
		void feed.refetch()
	}

	const refresh = async () => {
		setManualRefreshing(true)

		try {
			if (mode === 'subscriptions') await artists.refetch()
			await feed.refetch()
		} finally {
			setManualRefreshing(false)
		}
	}

	const empty =
		feed.isPending && !failed ? (
			<ActivityIndicator style={styles.message} />
		) : (
			<Text style={styles.message}>暂无内容</Text>
		)

	if (Platform.OS !== 'android') return null

	return (
		<View style={inline ? undefined : styles.container}>
			{title && (
				<View style={styles.heading}>
					<Text variant='titleMedium'>{title}</Text>
					{onMore && <Button onPress={onMore}>查看更多</Button>}
				</View>
			)}
			{mode === 'favorites' && (
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					style={styles.tabBar}
					contentContainerStyle={styles.chips}
				>
					{LIBRARY.map((tab) => (
						<VVFilterChip
							compact
							key={tab.id}
							selected={library === tab.id}
							onPress={() => setLibrary(tab.id)}
						>
							{tab.label}
						</VVFilterChip>
					))}
				</ScrollView>
			)}
			{mode === 'favorites' &&
				!!account &&
				library === 'FEmusic_liked_playlists' && (
					<View style={styles.heading}>
						<Text variant='titleSmall'>{items.length} 个歌单</Text>
						<Button
							icon='plus'
							testID='youtube-library-create-playlist'
							onPress={() => setCreateVisible(true)}
						>
							新建歌单
						</Button>
					</View>
				)}
			{needsAccount && !account && !accountQuery.isPending ? (
				<View style={styles.message}>
					<Text>连接 YouTube Music 后查看你的音乐库与关注歌手</Text>
					<Button
						testID='youtube-connect'
						onPress={() => setAccountVisible(true)}
					>
						连接 YouTube Music 账号
					</Button>
				</View>
			) : (
				<>
					{failed && <Button onPress={retry}>加载失败，点击重试</Button>}
					{inline ? (
						<View>
							{visibleItems.length ? visibleItems.map(renderItem) : empty}
							{preview && !expanded
								? !onMore && (
										<Button onPress={() => setExpanded(true)}>
											查看全部 YouTube Music 结果
										</Button>
									)
								: footer}
						</View>
					) : (
						<LegendList
							key={`${browseId}:${query}`}
							data={visibleItems}
							keyExtractor={youtubeItemKey}
							renderItem={({ item }) => renderItem(item)}
							extraData={{ actions, browseId, trackMap }}
							estimatedItemSize={92}
							recycleItems
							contentContainerStyle={{ paddingBottom: insets.bottom + 100 }}
							ListEmptyComponent={empty}
							ListFooterComponent={footer}
							refreshControl={
								<ThemedRefreshControl
									refreshing={manualRefreshing}
									onRefresh={refresh}
								/>
							}
							onEndReached={() => {
								if (
									feed.hasNextPage &&
									!feed.isFetching &&
									!feed.isFetchNextPageError
								)
									void feed.fetchNextPage()
							}}
							onEndReachedThreshold={0.4}
						/>
					)}
				</>
			)}
			<CreateYouTubePlaylistDialog
				key={account?.revision ?? 'guest'}
				visible={createVisible && !!account}
				onDismiss={() => setCreateVisible(false)}
			/>
			<AddSongToYouTubePlaylistModal
				key={account?.revision ?? 'guest'}
				song={pendingSong}
				onDismiss={() => setPendingSong(null)}
			/>
			<YouTubeAccountDialog
				visible={accountVisible}
				onDismiss={() => setAccountVisible(false)}
			/>
		</View>
	)
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	tabBar: { flexGrow: 0 },
	chips: { gap: 8, paddingHorizontal: 16, paddingVertical: 8 },
	heading: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		padding: 16,
	},
	message: { margin: 24, gap: 12, alignItems: 'center', textAlign: 'center' },
	row: { flexDirection: 'row', alignItems: 'center', paddingRight: 8 },
	touchable: { flex: 1 },
	metadata: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 12,
		padding: 12,
	},
	text: { flex: 1, gap: 6 },
})
