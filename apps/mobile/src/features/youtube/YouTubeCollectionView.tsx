import { LegendList } from '@legendapp/list/react-native'
import { useRouter } from 'expo-router'
import { useEffect, useMemo, useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { Button, Text } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import ThemedRefreshControl from '@/components/theme/ThemedRefreshControl'
import { UnifiedTrackRow } from '@/features/vv/components/UnifiedTrackRow'
import { mergeYouTubeShelves } from '@/features/vv/components/YouTubeDiscoverShelves'
import { playUnifiedTracks } from '@/features/vv/trackPersistence'
import {
	toUnifiedYouTubeTrack,
	type UnifiedMusicTrack,
} from '@/features/vv/types'
import { useUnifiedTrackActions } from '@/features/vv/useUnifiedTrackActions'
import { useEnrichYouTubeTrackTags } from '@/features/vv/youtubeTagEnrichment'
import { AddSongToYouTubePlaylistModal } from '@/features/youtube/AddSongToYouTubePlaylistModal'
import {
	browseYouTubeMusic,
	saveYouTubeCollection,
	youtubeCloudKey,
} from '@/features/youtube/api'
import { youtubeItemKey } from '@/features/youtube/parsers'
import type {
	YouTubeCollectionItem,
	YouTubeSongItem,
} from '@/features/youtube/types'
import {
	useYouTubeAccount,
	YouTubeAccountDialog,
} from '@/features/youtube/YouTubeAccountDialog'
import {
	YouTubeCollectionShelf,
	openYouTubeCollection,
} from '@/features/youtube/YouTubeCollectionShelf'
import { importYouTubeCollectionToLocalPlaylist } from '@/features/youtube/youtubePlaylistImport'
import { collectYouTubeCollectionSongs } from '@/features/youtube/youtubePlaylistPagination'
import {
	useTracedInfiniteQuery,
	useTracedMutation,
} from '@/hooks/utils/useTracedQuery'
import { queryClient } from '@/lib/config/queryClient'
import { toastAndLogError } from '@/utils/error-handling'
import toast from '@/utils/toast'

type CollectionRow =
	| {
			kind: 'heading'
			key: string
			title: string
			browseId?: string
			params?: string
	  }
	| { kind: 'track'; key: string; track: UnifiedMusicTrack }
	| { kind: 'collections'; key: string; items: YouTubeCollectionItem[] }

const firstPage = (): string | null => null

export function YouTubeCollectionView({
	collection,
}: {
	collection: YouTubeCollectionItem
}) {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const { data: account } = useYouTubeAccount()
	const [accountVisible, setAccountVisible] = useState(false)
	const [pendingSong, setPendingSong] = useState<YouTubeSongItem | null>(null)

	const [saveState, setSaveState] = useState<{
		identity: string
		saved: boolean
	} | null>(null)

	const identity = `${account?.revision ?? 'guest'}:${collection.browseId}`
	const needsAccount = collection.browseId === 'VLLM'

	useEffect(() => {
		setPendingSong(null)
	}, [account?.revision])

	const feed = useTracedInfiniteQuery({
		span: { name: 'youtube.collection.browse' },
		queryKey: [
			...youtubeCloudKey,
			account?.revision ?? 'guest',
			'collection',
			collection.browseId,
			collection.params ?? '',
		],
		queryFn: async ({ pageParam, signal }) => {
			const page = await browseYouTubeMusic(
				collection.browseId,
				pageParam,
				collection.params,
			)

			signal.throwIfAborted()

			return page
		},
		initialPageParam: firstPage(),
		getNextPageParam: (page, _pages, _param, params) =>
			page.continuation && !params.includes(page.continuation)
				? page.continuation
				: undefined,
		enabled: Platform.OS === 'android' && (!needsAccount || !!account),
		staleTime: 2 * 60 * 1000,
		retry: 1,
		meta: { silent: true },
	})

	const header = feed.data?.pages[0]?.header

	const saved =
		saveState?.identity === identity
			? saveState.saved
			: (header?.saved ?? false)

	const current: YouTubeCollectionItem = {
		...collection,
		title:
			header?.title ||
			collection.title ||
			(collection.kind === 'artist'
				? 'YouTube Music 歌手'
				: collection.kind === 'album'
					? 'YouTube Music 专辑'
					: 'YouTube Music 歌单'),
		subtitle: header?.subtitle || collection.subtitle,
		coverUrl: header?.coverUrl || collection.coverUrl,
	}

	const items = useMemo(
		() =>
			Array.from(
				new Map(
					(feed.data?.pages.flatMap((page) => page.items) ?? []).map((item) => [
						youtubeItemKey(item),
						item,
					]),
				).values(),
			),
		[feed.data],
	)

	const songs = items.flatMap((item) => (item.kind === 'song' ? [item] : []))

	const collectionRows = useMemo(() => {
		const result: CollectionRow[] = []
		const seen = new Set<string>()

		const addSongs = (entries: readonly YouTubeSongItem[]) => {
			for (const song of entries) {
				if (seen.has(song.videoId)) continue
				seen.add(song.videoId)
				result.push({
					kind: 'track',
					key: `song:${song.videoId}`,
					track: toUnifiedYouTubeTrack(song),
				})
			}
		}

		if (collection.kind === 'artist') {
			const shelves = mergeYouTubeShelves(
				feed.data?.pages.flatMap((page) => page.shelves) ?? [],
			)

			for (const [index, shelf] of shelves.entries()) {
				result.push({
					kind: 'heading',
					key: `heading:${index}`,
					title: shelf.title || '热门歌曲',
					browseId: shelf.moreBrowseId,
					params: shelf.moreParams,
				})
				addSongs(
					shelf.items.flatMap((item) => (item.kind === 'song' ? [item] : [])),
				)

				const collections = shelf.items.flatMap((item) =>
					item.kind !== 'song' ? [item] : [],
				)

				if (collections.length)
					result.push({
						kind: 'collections',
						key: `collections:${index}`,
						items: collections,
					})
			}
		}

		const ungrouped = items.flatMap((item) =>
			item.kind === 'song' && !seen.has(item.videoId) ? [item] : [],
		)

		if (ungrouped.length) {
			result.push({
				kind: 'heading',
				key: 'other-songs',
				title: collection.kind === 'artist' ? '更多歌曲 / 视频' : '曲目',
			})
			addSongs(ungrouped)
		}

		return result
	}, [collection.kind, feed.data, items])

	const enrichedTracks = useEnrichYouTubeTrackTags(
		collectionRows.flatMap((row) => (row.kind === 'track' ? [row.track] : [])),
	)

	const trackMap = new Map(
		enrichedTracks.map((track) => [track.uniqueKey, track]),
	)

	const rows = collectionRows.map((row) =>
		row.kind === 'track'
			? { ...row, track: trackMap.get(row.track.uniqueKey) ?? row.track }
			: row,
	)

	const actions = useUnifiedTrackActions({
		onAddToYouTubePlaylist: (track) => {
			if (!account) {
				setAccountVisible(true)

				return
			}

			setPendingSong(track.youtubeSong ?? null)
		},
	})

	const operation = useTracedMutation({
		span: { name: 'youtube.collection.action' },
		mutationFn: async (action: 'play' | 'import' | 'save') => {
			if (action === 'save') {
				await saveYouTubeCollection(current, !saved)
				setSaveState({ identity, saved: !saved })
				await queryClient.invalidateQueries({ queryKey: youtubeCloudKey })
				toast.success(
					current.kind === 'artist'
						? saved
							? '已取消关注歌手'
							: '已关注歌手'
						: saved
							? '已取消收藏'
							: '已收藏到 YouTube Music',
				)
			} else if (action === 'import') {
				const result = await importYouTubeCollectionToLocalPlaylist(current)
				toast.success(`已导入 ${result.count} 首歌曲到本地歌单`)
				router.push({
					pathname: '/playlist/local/[id]',
					params: { id: result.playlistId },
				})
			} else {
				const allSongs =
					current.kind === 'artist'
						? songs
						: await collectYouTubeCollectionSongs(current, browseYouTubeMusic)

				await playUnifiedTracks(allSongs.map(toUnifiedYouTubeTrack))
			}
		},
		onError: (error) =>
			toastAndLogError('YouTube Music 操作失败', error, 'YouTube.Collection'),
	})

	const hero = (
		<View style={styles.hero}>
			<View style={styles.heroInfo}>
				<CoverWithPlaceHolder
					id={current.browseId}
					title={current.title}
					cover={current.coverUrl}
					size={120}
				/>
				<View style={styles.metadata}>
					<Text variant='headlineSmall'>{current.title}</Text>
					{!!current.subtitle && (
						<Text variant='bodyMedium'>{current.subtitle}</Text>
					)}
					<Text variant='bodySmall'>
						{collection.kind === 'artist'
							? '歌手'
							: collection.kind === 'album'
								? '专辑'
								: '歌单'}{' '}
						· {songs.length} 首{feed.hasNextPage ? '以上' : ''}
					</Text>
				</View>
			</View>
			<View style={styles.buttons}>
				<Button
					mode='contained'
					icon='play'
					disabled={operation.isPending || !songs.length}
					onPress={() => operation.mutate('play')}
				>
					播放全部
				</Button>
				{collection.kind !== 'artist' && (
					<Button
						mode='contained-tonal'
						icon='playlist-plus'
						disabled={operation.isPending || feed.isPending}
						onPress={() => operation.mutate('import')}
					>
						导入到本地歌单
					</Button>
				)}
				<Button
					mode='outlined'
					icon={
						collection.kind === 'artist'
							? 'account-plus-outline'
							: 'heart-outline'
					}
					disabled={operation.isPending}
					onPress={() => {
						if (!account) {
							setAccountVisible(true)

							return
						}

						operation.mutate('save')
					}}
				>
					{collection.kind === 'artist'
						? saved
							? '已关注歌手'
							: '关注歌手'
						: saved
							? '已收藏'
							: '收藏'}
				</Button>
			</View>
			{operation.isPending && <ActivityIndicator />}
			{feed.isError && (
				<Button
					onPress={() =>
						void (feed.isFetchNextPageError
							? feed.fetchNextPage()
							: feed.refetch())
					}
				>
					加载失败，点击重试
				</Button>
			)}
		</View>
	)

	if (Platform.OS !== 'android')
		return <Text style={styles.message}>YouTube Music 目前仅支持 Android</Text>

	if (needsAccount && !account)
		return (
			<View style={styles.hero}>
				<Text>连接 YouTube Music 后查看喜欢的歌曲</Text>
				<Button onPress={() => setAccountVisible(true)}>连接账号</Button>
				<YouTubeAccountDialog
					visible={accountVisible}
					onDismiss={() => setAccountVisible(false)}
				/>
			</View>
		)

	return (
		<View style={styles.container}>
			<LegendList
				data={rows}
				keyExtractor={(row) => row.key}
				extraData={{ actions, operation }}
				estimatedItemSize={100}
				recycleItems
				contentContainerStyle={{ paddingBottom: insets.bottom + 100 }}
				ListHeaderComponent={hero}
				renderItem={({ item }) => {
					if (item.kind === 'track')
						return (
							<UnifiedTrackRow
								item={item.track}
								onPress={(track) => {
									void actions.playNow(track).catch(() => undefined)
								}}
								menuItems={actions.buildMenuItems(item.track)}
							/>
						)

					if (item.kind === 'collections')
						return (
							<YouTubeCollectionShelf
								title=''
								items={item.items}
							/>
						)

					return (
						<View style={styles.sectionHeading}>
							<Text variant='titleMedium'>{item.title}</Text>
							{item.browseId && (
								<Button
									onPress={() =>
										openYouTubeCollection({
											kind: item.browseId?.startsWith('UC')
												? 'artist'
												: item.browseId?.startsWith('MPRE')
													? 'album'
													: 'playlist',
											browseId: item.browseId ?? '',
											params: item.params,
											title: item.title,
											subtitle: '',
											coverUrl: null,
										})
									}
								>
									查看全部
								</Button>
							)}
						</View>
					)
				}}
				ListEmptyComponent={
					feed.isPending ? (
						<ActivityIndicator />
					) : (
						<Text style={styles.message}>暂无可播放曲目</Text>
					)
				}
				refreshControl={
					<ThemedRefreshControl
						refreshing={feed.isRefetching}
						onRefresh={() => void feed.refetch()}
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
				ListFooterComponent={
					feed.isFetchingNextPage ? (
						<ActivityIndicator />
					) : feed.hasNextPage ? (
						<Button onPress={() => void feed.fetchNextPage()}>加载更多</Button>
					) : null
				}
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
	hero: { padding: 16, gap: 20 },
	heroInfo: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 20,
		alignItems: 'center',
	},
	metadata: { flex: 1, minWidth: 140, gap: 8 },
	buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
	sectionHeading: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		padding: 16,
	},
	message: { padding: 24, textAlign: 'center' },
})
