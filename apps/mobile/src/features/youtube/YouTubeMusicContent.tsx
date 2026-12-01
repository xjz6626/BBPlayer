import { Orpheus } from '@bbplayer/orpheus'
import { useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { FlatList, Platform, ScrollView, StyleSheet, View } from 'react-native'
import {
	Button,
	Chip,
	Text,
	TouchableRipple,
	useTheme,
} from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import type { TrackMenuItem } from '@/features/playlist/remote/components/PlaylistItem'
import { TrackMenuButton } from '@/features/playlist/remote/components/TrackMenuButton'
import {
	addSongToYouTubePlaylist,
	browseYouTubeMusic,
	getSubscribedArtists,
	saveYouTubeCollection,
	likeYouTubeSong,
	youtubeCloudKey,
} from '@/features/youtube/api'
import {
	isSubscribedMusicUpload,
	youtubeItemKey,
} from '@/features/youtube/parsers'
import type {
	YouTubeBrowsePage,
	YouTubeCollectionItem,
	YouTubeItem,
	YouTubeSongItem,
} from '@/features/youtube/types'
import {
	useYouTubeAccount,
	YouTubeAccountDialog,
} from '@/features/youtube/YouTubeAccountDialog'
import { useModalStore } from '@/hooks/stores/useModalStore'
import {
	useTracedInfiniteQuery,
	useTracedQuery,
} from '@/hooks/utils/useTracedQuery'
import { queryClient } from '@/lib/config/queryClient'
import { saveYouTubeSong } from '@/lib/services/youtubeMusic'
import { toastAndLogError } from '@/utils/error-handling'
import { addToQueue } from '@/utils/player'
import { formatDurationToHHMMSS } from '@/utils/time'
import toast from '@/utils/toast'

const LIBRARY = [
	{ id: 'VLLM', label: '喜欢的歌曲' },
	{ id: 'FEmusic_liked_videos', label: '收藏歌曲' },
	{ id: 'FEmusic_liked_playlists', label: '歌单' },
	{ id: 'FEmusic_liked_albums', label: '专辑' },
] as const

const firstPage = (): string | null => null

export interface YouTubeMusicContentProps {
	mode:
		| 'recommendations'
		| 'subscriptions'
		| 'favorites'
		| 'artists'
		| 'search'
		| 'collection'
	query?: string
	collection?: YouTubeCollectionItem
	inline?: boolean
	preview?: number
	title?: string
	onMore?: () => void
}

type SongAction =
	| 'play'
	| 'next'
	| 'queue'
	| 'playlist'
	| 'like'
	| 'unlike'
	| 'remote-playlist'
	| 'artist'

const invalidate = () =>
	queryClient.invalidateQueries({ queryKey: youtubeCloudKey })

export function YouTubeMusicContent({
	mode,
	query = '',
	collection,
	inline = false,
	preview,
	title,
	onMore,
}: YouTubeMusicContentProps) {
	const router = useRouter()
	const { colors } = useTheme()
	const insets = useSafeAreaInsets()
	const openModal = useModalStore((state) => state.open)
	const accountQuery = useYouTubeAccount()
	const account = accountQuery.data
	const [accountVisible, setAccountVisible] = useState(false)
	const [expanded, setExpanded] = useState(false)
	const [library, setLibrary] = useState<string>('VLLM')
	const [pendingSong, setPendingSong] = useState<YouTubeSongItem | null>(null)
	const [liked, setLiked] = useState<Record<string, boolean>>({})
	const busy = useRef(false)
	const [busyId, setBusyId] = useState<string | null>(null)
	const detail = pendingSong ? undefined : collection
	const searching = mode === 'search' && !detail && !pendingSong
	const subscriptions = mode === 'subscriptions' && !detail && !pendingSong

	const browseId =
		detail?.browseId ??
		(pendingSong
			? 'FEmusic_liked_playlists'
			: mode === 'favorites'
				? library
				: mode === 'artists'
					? 'FEmusic_library_corpus_artists'
					: mode === 'subscriptions'
						? 'FEsubscriptions'
						: 'FEmusic_home')

	const needsAccount = !searching && browseId !== 'FEmusic_home'

	useEffect(() => {
		setPendingSong(null)
		setLiked({})
	}, [account?.revision])

	const artists = useTracedQuery({
		span: { name: 'youtube.subscriptions.artists' },
		queryKey: [
			...youtubeCloudKey,
			account?.revision ?? 'guest',
			'subscribed-artists',
		],
		queryFn: ({ signal }) => getSubscribedArtists(signal),
		enabled: !!account && subscriptions,
		staleTime: 5 * 60 * 1000,
		retry: 1,
		meta: { silent: true },
	})

	const feed = useTracedInfiniteQuery({
		span: { name: 'youtube.music.browse' },
		queryKey: [
			...youtubeCloudKey,
			account?.revision ?? 'guest',
			searching ? 'search' : browseId,
			searching ? query : (detail?.params ?? ''),
		],
		queryFn: async ({ pageParam, signal }): Promise<YouTubeBrowsePage> => {
			if (!searching) {
				const page = await browseYouTubeMusic(
					browseId,
					pageParam,
					detail?.params,
				)

				signal.throwIfAborted()

				return page
			}

			const page = await Orpheus.searchYouTubeMusic(query, pageParam)
			signal.throwIfAborted()

			return {
				items: page.items.map((song): YouTubeSongItem => ({
					...song,
					kind: 'song',
				})),
				continuation: page.continuation,
			}
		},
		initialPageParam: firstPage(),
		getNextPageParam: (page) => page.continuation ?? undefined,
		enabled:
			Platform.OS === 'android' &&
			!accountQuery.isPending &&
			(!needsAccount || !!account) &&
			(!subscriptions || !!artists.data) &&
			(!searching || !!query.trim()),
		staleTime: 2 * 60 * 1000,
		retry: 1,
		meta: { silent: true },
	})

	const items = Array.from(
		new Map(
			(feed.data?.pages.flatMap((page) => page.items) ?? []).map((item) => [
				youtubeItemKey(item),
				item,
			]),
		).values(),
	)
		.filter(
			(item) =>
				!subscriptions ||
				(item.kind === 'song' &&
					!!artists.data &&
					isSubscribedMusicUpload(item, artists.data)),
		)
		.filter(
			(item) =>
				(!pendingSong ||
					(item.kind === 'playlist' && item.browseId !== 'VLLM')) &&
				(mode !== 'artists' ||
					!!detail ||
					!!pendingSong ||
					item.kind === 'artist'),
		)

	const failed = feed.isError || (subscriptions && artists.isError)

	const loading =
		!failed &&
		(accountQuery.isPending ||
			(subscriptions && artists.isPending) ||
			feed.isPending)

	const requireAccount = () => {
		if (account) return true
		setAccountVisible(true)

		return false
	}

	const navigateToCollection = (item: YouTubeCollectionItem) => {
		router.push({
			pathname: '/youtube-music',
			params: {
				browseId: item.browseId,
				title: item.title,
				kind: item.kind,
				params: item.params ?? '',
			},
		})
	}

	const act = async (song: YouTubeSongItem, action: SongAction) => {
		if (
			['like', 'unlike', 'remote-playlist', 'artist'].includes(action) &&
			!requireAccount()
		)
			return

		if (action === 'remote-playlist') {
			setPendingSong(song)

			return
		}

		if (action === 'artist') {
			const id = song.artistUrl.split('/').at(-1)

			if (id?.startsWith('UC'))
				navigateToCollection({
					kind: 'artist',
					browseId: id,
					title: song.artistName,
					subtitle: '',
					coverUrl: null,
				})

			return
		}

		if (busy.current) return
		busy.current = true
		setBusyId(song.videoId)

		try {
			if (action === 'like' || action === 'unlike') {
				await likeYouTubeSong(song, action === 'like')
				setLiked((previous) => ({
					...previous,
					[song.videoId]: action === 'like',
				}))
				void invalidate()
				toast.success(
					action === 'like'
						? '已收藏到 YouTube Music 喜欢的歌曲'
						: '已取消喜欢',
				)

				return
			}

			const track = await saveYouTubeSong(song)

			if (action === 'playlist') {
				openModal('UpdateTrackLocalPlaylists', { track })

				return
			}

			const added = await addToQueue({
				tracks: [track],
				playNow: action === 'play',
				startFromKey: action === 'play' ? track.uniqueKey : undefined,
				playNext: action === 'next',
				clearQueue: false,
			})

			if (added && action !== 'play')
				toast.success(
					action === 'next' ? '已添加到下一首播放' : '已加入播放队列',
				)
		} catch (error) {
			toastAndLogError('YouTube Music 操作失败', error, 'UI.YouTubeMusic')
		} finally {
			busy.current = false
			setBusyId(null)
		}
	}

	const saveCollection = async (
		item: YouTubeCollectionItem,
		saved: boolean,
	) => {
		if (!requireAccount() || busy.current) return
		busy.current = true
		setBusyId(youtubeItemKey(item))

		try {
			await saveYouTubeCollection(item, saved)
			void invalidate()
			toast.success(
				saved ? '已保存到 YouTube Music 账号' : '已从 YouTube Music 账号移除',
			)
		} catch (error) {
			toastAndLogError('更新 YouTube Music 收藏失败', error, 'UI.YouTubeMusic')
		} finally {
			busy.current = false
			setBusyId(null)
		}
	}

	const openCollection = async (item: YouTubeCollectionItem) => {
		if (!pendingSong) {
			navigateToCollection(item)

			return
		}

		if (!requireAccount() || busy.current) return
		busy.current = true
		setBusyId(youtubeItemKey(item))

		try {
			await addSongToYouTubePlaylist(pendingSong, item)
			setPendingSong(null)
			void invalidate()
			toast.success('已添加到 YouTube Music 歌单')
		} catch (error) {
			toastAndLogError(
				'添加失败，请确认你有该歌单的编辑权限',
				error,
				'UI.YouTubeMusic',
			)
		} finally {
			busy.current = false
			setBusyId(null)
		}
	}

	const menu = (item: YouTubeItem): TrackMenuItem[] => {
		if (item.kind !== 'song') {
			if (item.owned)
				return [
					{ title: '打开我的歌单', onPress: () => void openCollection(item) },
				]
			const saved = !detail && (mode === 'favorites' || mode === 'artists')

			return [
				{
					title:
						item.kind === 'artist'
							? saved
								? '取消关注'
								: '关注音乐人'
							: saved
								? '取消收藏'
								: '收藏到 YouTube Music',
					onPress: () => void saveCollection(item, !saved),
				},
			]
		}

		const isLiked =
			liked[item.videoId] ?? (item.likeStatus === 'LIKE' || browseId === 'VLLM')

		return [
			{ title: '立即播放', onPress: () => void act(item, 'play') },
			{ title: '下一首播放', onPress: () => void act(item, 'next') },
			{ title: '加入播放队列', onPress: () => void act(item, 'queue') },
			{
				title: isLiked ? '取消喜欢' : '收藏到 YouTube Music',
				onPress: () => void act(item, isLiked ? 'unlike' : 'like'),
			},
			{
				title: '添加到 YouTube Music 歌单',
				onPress: () => void act(item, 'remote-playlist'),
			},
			{ title: '添加到本地歌单', onPress: () => void act(item, 'playlist') },
			...(item.artistUrl.includes('/channel/UC')
				? [
						{
							title: '查看音乐人 / 关注',
							onPress: () => void act(item, 'artist'),
						},
					]
				: []),
		]
	}

	const back = () => {
		setPendingSong(null)
	}

	const renderItem = (item: YouTubeItem) => (
		<View
			key={youtubeItemKey(item)}
			style={styles.row}
		>
			<TouchableRipple
				style={styles.song}
				disabled={!!busyId}
				onPress={() =>
					item.kind === 'song'
						? void act(item, 'play')
						: void openCollection(item)
				}
				accessibilityLabel={`${item.kind === 'song' ? '播放' : '打开'} ${item.title}`}
			>
				<View style={styles.songContent}>
					<CoverWithPlaceHolder
						id={youtubeItemKey(item)}
						title={item.title}
						cover={item.coverUrl}
						size={52}
					/>
					<View style={styles.metadata}>
						<Text
							numberOfLines={2}
							variant='bodyLarge'
						>
							{item.title}
						</Text>
						<Text
							numberOfLines={1}
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							{item.kind === 'song'
								? `${item.artistName}${item.duration ? ` · ${formatDurationToHHMMSS(item.duration)}` : ''}`
								: `${item.kind === 'artist' ? '音乐人' : item.kind === 'album' ? '专辑' : '歌单'} · ${item.subtitle}`}
						</Text>
					</View>
				</View>
			</TouchableRipple>
			{busyId ===
			(item.kind === 'song' ? item.videoId : youtubeItemKey(item)) ? (
				<ActivityIndicator size='small' />
			) : (
				<TrackMenuButton
					accessibilityLabel={`${item.title} 的更多选项`}
					testID={`youtube-menu-${youtubeItemKey(item)}`}
					menuItems={menu(item)}
				/>
			)}
		</View>
	)

	const footer = feed.isFetchingNextPage ? (
		<ActivityIndicator />
	) : feed.hasNextPage ? (
		<Button onPress={() => void feed.fetchNextPage()}>
			{feed.isFetchNextPageError ? '加载更多失败，点击重试' : '加载更多'}
		</Button>
	) : null

	const empty = (
		<Text style={styles.message}>
			{subscriptions
				? '这一页没有关注音乐人的新歌或 MV，可继续加载更多。'
				: '暂无内容'}
		</Text>
	)

	const visibleItems =
		preview && !expanded && !pendingSong ? items.slice(0, preview) : items

	if (Platform.OS !== 'android') return null

	return (
		<View style={inline ? undefined : styles.container}>
			{title ? (
				<View style={styles.sectionHeader}>
					<Text
						variant='titleMedium'
						style={styles.sectionTitle}
					>
						{title}
					</Text>
					{onMore ? (
						<Button
							compact
							onPress={onMore}
						>
							查看更多
						</Button>
					) : null}
				</View>
			) : null}
			{pendingSong ? (
				<View style={styles.sectionHeader}>
					<Button
						icon='arrow-left'
						onPress={back}
					>
						返回
					</Button>
					<Text
						style={styles.metadata}
						numberOfLines={1}
					>
						{pendingSong ? '选择要添加的 YouTube 歌单' : detail?.title}
					</Text>
				</View>
			) : null}
			{mode === 'favorites' && !detail && !pendingSong ? (
				<View>
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={styles.chips}
					>
						{LIBRARY.map((item) => (
							<Chip
								key={item.id}
								selected={library === item.id}
								onPress={() => setLibrary(item.id)}
							>
								{item.label}
							</Chip>
						))}
					</ScrollView>
				</View>
			) : null}
			{detail ? (
				<Button
					disabled={!!busyId}
					onPress={() => void saveCollection(detail, true)}
				>
					{detail.kind === 'artist' ? '关注这位音乐人' : '收藏到 YouTube Music'}
				</Button>
			) : null}
			{!account && mode === 'recommendations' ? (
				<Button
					compact
					onPress={() => setAccountVisible(true)}
				>
					登录 YouTube Music 获取个人推荐
				</Button>
			) : null}
			{needsAccount && !account && !accountQuery.isPending ? (
				<View style={styles.message}>
					<Text>
						登录 YouTube Music 后查看
						{mode === 'subscriptions'
							? '关注音乐人的新歌和 MV'
							: mode === 'artists'
								? '关注的音乐人'
								: '收藏'}
					</Text>
					<Button
						testID='youtube-connect'
						onPress={() => setAccountVisible(true)}
					>
						连接 YouTube Music 账号
					</Button>
				</View>
			) : loading ? (
				<ActivityIndicator style={styles.message} />
			) : failed && !feed.data ? (
				<View style={styles.message}>
					<Text>加载失败，请检查网络和账号登录状态</Text>
					<Button
						onPress={() => {
							if (subscriptions) void artists.refetch()
							void feed.refetch()
						}}
					>
						重试
					</Button>
					<Button onPress={() => setAccountVisible(true)}>重新登录</Button>
				</View>
			) : inline ? (
				<View>
					{visibleItems.length ? visibleItems.map(renderItem) : empty}
					{preview && !expanded && !pendingSong ? (
						onMore ? null : (
							<Button onPress={() => setExpanded(true)}>
								查看全部 YouTube Music 结果
							</Button>
						)
					) : (
						footer
					)}
				</View>
			) : (
				<FlatList
					data={visibleItems}
					keyExtractor={youtubeItemKey}
					renderItem={({ item }) => renderItem(item)}
					contentContainerStyle={{ paddingBottom: insets.bottom + 100 }}
					refreshing={feed.isRefetching}
					onRefresh={() => {
						if (subscriptions) void artists.refetch()
						void feed.refetch()
					}}
					onEndReached={() => {
						if (
							feed.hasNextPage &&
							!feed.isFetchingNextPage &&
							!feed.isFetchNextPageError
						)
							void feed.fetchNextPage()
					}}
					onEndReachedThreshold={0.5}
					ListEmptyComponent={empty}
					ListFooterComponent={footer ?? undefined}
				/>
			)}
			<YouTubeAccountDialog
				visible={accountVisible}
				onDismiss={() => setAccountVisible(false)}
			/>
		</View>
	)
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	chips: { paddingHorizontal: 16, paddingVertical: 8, gap: 8 },
	sectionHeader: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 16,
		paddingTop: 12,
	},
	sectionTitle: { fontWeight: 'bold', flex: 1 },
	message: { margin: 24, alignItems: 'center' },
	row: { flexDirection: 'row', alignItems: 'center', paddingRight: 8 },
	song: { flex: 1 },
	songContent: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 16,
		paddingVertical: 10,
		gap: 12,
	},
	metadata: { flex: 1 },
})
