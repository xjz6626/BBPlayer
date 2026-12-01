import { Orpheus } from '@bbplayer/orpheus'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import {
	FlatList,
	Keyboard,
	Platform,
	ScrollView,
	StyleSheet,
	View,
} from 'react-native'
import {
	Appbar,
	Button,
	Chip,
	Searchbar,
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
import { useNowPlayingBar } from '@/hooks/ui/useNowPlayingBar'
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

const TABS = [
	{ id: 'recommendations', label: '为你推荐', browseId: 'FEmusic_home' },
	{ id: 'subscriptions', label: '关注动态', browseId: 'FEsubscriptions' },
	{ id: 'favorites', label: '收藏', browseId: 'VLLM' },
	{ id: 'search', label: '搜索', browseId: '' },
] as const

const LIBRARY = [
	{ id: 'VLLM', label: '喜欢的歌曲' },
	{ id: 'FEmusic_liked_videos', label: '收藏歌曲' },
	{ id: 'FEmusic_liked_playlists', label: '歌单' },
	{ id: 'FEmusic_liked_albums', label: '专辑' },
	{ id: 'FEmusic_library_corpus_artists', label: '关注的音乐人' },
] as const

const SUGGESTIONS = [
	'初音ミク',
	'重音テト',
	'DECO*27',
	'ピノキオピー',
	'稲葉曇',
]

const firstPage = (): string | null => null

type Tab = (typeof TABS)[number]['id']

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

export default function YouTubeMusicPage() {
	useNowPlayingBar()
	const router = useRouter()
	const params = useLocalSearchParams<{ tab?: string }>()
	const { colors } = useTheme()
	const insets = useSafeAreaInsets()
	const openModal = useModalStore((state) => state.open)
	const accountQuery = useYouTubeAccount()
	const account = accountQuery.data
	const [accountVisible, setAccountVisible] = useState(false)

	const [tab, setTab] = useState<Tab>(
		params.tab === 'subscriptions' ? 'subscriptions' : 'recommendations',
	)

	const [library, setLibrary] = useState<string>('VLLM')
	const [input, setInput] = useState('初音ミク')
	const [query, setQuery] = useState('初音ミク')
	const [stack, setStack] = useState<YouTubeCollectionItem[]>([])
	const [pendingSong, setPendingSong] = useState<YouTubeSongItem | null>(null)
	const [liked, setLiked] = useState<Record<string, boolean>>({})
	const busy = useRef(false)
	const [busyId, setBusyId] = useState<string | null>(null)
	const detail = stack.at(-1)
	const searching = tab === 'search' && !detail && !pendingSong
	const subscriptions = tab === 'subscriptions' && !detail && !pendingSong

	const browseId =
		detail?.browseId ??
		(pendingSong
			? 'FEmusic_liked_playlists'
			: tab === 'favorites'
				? library
				: (TABS.find((item) => item.id === tab)?.browseId ?? ''))

	const needsAccount = !searching && browseId !== 'FEmusic_home'

	useEffect(() => {
		setStack([])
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
			(!subscriptions || !!artists.data),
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
				!pendingSong || (item.kind === 'playlist' && item.browseId !== 'VLLM'),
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

	const changeTab = (next: Tab) => {
		setTab(next)
		setStack([])
		setPendingSong(null)
	}

	const submit = (keyword = input) => {
		const next = keyword.trim()

		if (!next) return
		Keyboard.dismiss()
		setInput(next)

		if (next === query) void feed.refetch()
		else setQuery(next)
	}

	const act = async (song: YouTubeSongItem, action: SongAction) => {
		if (
			['like', 'unlike', 'remote-playlist', 'artist'].includes(action) &&
			!requireAccount()
		)
			return

		if (action === 'remote-playlist') {
			setPendingSong(song)
			setStack([])

			return
		}

		if (action === 'artist') {
			const id = song.artistUrl.split('/').at(-1)

			if (id?.startsWith('UC'))
				setStack((previous) => [
					...previous,
					{
						kind: 'artist',
						browseId: id,
						title: song.artistName,
						subtitle: '',
						coverUrl: null,
					},
				])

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
		if (!requireAccount()) return

		if (!pendingSong) {
			setStack((previous) => [...previous, item])

			return
		}

		if (busy.current) return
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
			const saved = !detail && tab === 'favorites'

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
		if (pendingSong) setPendingSong(null)
		else if (detail) setStack((previous) => previous.slice(0, -1))
		else router.back()
	}

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header elevated>
				<Appbar.BackAction onPress={back} />
				<Appbar.Content
					title={
						pendingSong
							? '选择 YouTube 歌单'
							: (detail?.title ?? 'YouTube Music')
					}
				/>
				<Appbar.Action
					icon='account-circle'
					disabled={!!busyId}
					accessibilityLabel='YouTube Music 账号'
					testID='youtube-account'
					onPress={() => setAccountVisible(true)}
				/>
			</Appbar.Header>
			{Platform.OS !== 'android' ? (
				<Text style={styles.message}>YouTube Music 暂仅支持 Android</Text>
			) : (
				<>
					{!detail && !pendingSong ? (
						<View>
							<ScrollView
								horizontal
								showsHorizontalScrollIndicator={false}
								contentContainerStyle={styles.chips}
							>
								{TABS.map((item) => (
									<Chip
										key={item.id}
										selected={tab === item.id}
										onPress={() => changeTab(item.id)}
										testID={`youtube-tab-${item.id}`}
									>
										{item.label}
									</Chip>
								))}
							</ScrollView>
						</View>
					) : null}
					{tab === 'favorites' && !detail && !pendingSong ? (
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
					{searching ? (
						<>
							<Searchbar
								testID='youtube-search'
								accessibilityLabel='搜索 YouTube Music 歌曲或歌手'
								placeholder='搜索歌曲或歌手'
								value={input}
								onChangeText={setInput}
								maxLength={200}
								onSubmitEditing={() => submit()}
								onIconPress={() => submit()}
								style={styles.search}
							/>
							<View style={styles.suggestions}>
								{SUGGESTIONS.map((keyword) => (
									<Chip
										key={keyword}
										selected={query === keyword}
										onPress={() => submit(keyword)}
									>
										{keyword}
									</Chip>
								))}
							</View>
						</>
					) : null}
					{detail ? (
						<Button
							disabled={!!busyId}
							onPress={() => void saveCollection(detail, true)}
						>
							{detail.kind === 'artist'
								? '关注这位音乐人'
								: '收藏到 YouTube Music'}
						</Button>
					) : null}
					<Text
						variant='bodySmall'
						style={[styles.description, { color: colors.onSurfaceVariant }]}
					>
						{pendingSong
							? `将「${pendingSong.title}」添加到你有编辑权限的歌单`
							: subscriptions
								? '关注音乐人的新投稿，按发布时间排列，筛除明显的教学、访谈等内容。'
								: account
									? `${account.name} · 可与 B 站歌曲混合排队`
									: '登录可获取个人推荐、关注动态和收藏。需要可访问 YouTube 的网络。'}
					</Text>
					{needsAccount && !account && !accountQuery.isPending ? (
						<View style={styles.message}>
							<Text>
								登录后查看你的{tab === 'subscriptions' ? '关注动态' : '收藏'}
							</Text>
							<Button onPress={() => setAccountVisible(true)}>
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
					) : (
						<FlatList
							data={items}
							keyExtractor={youtubeItemKey}
							contentContainerStyle={{ paddingBottom: insets.bottom + 100 }}
							refreshing={feed.isRefetching}
							onRefresh={() => {
								if (subscriptions) void artists.refetch()
								void feed.refetch()
							}}
							renderItem={({ item }) => (
								<View style={styles.row}>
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
												{item.section ? (
													<Text
														numberOfLines={1}
														variant='labelSmall'
													>
														{item.section}
													</Text>
												) : null}
											</View>
										</View>
									</TouchableRipple>
									{busyId ===
									(item.kind === 'song'
										? item.videoId
										: youtubeItemKey(item)) ? (
										<ActivityIndicator size='small' />
									) : (
										<TrackMenuButton
											accessibilityLabel={`${item.title} 的更多选项`}
											testID={`youtube-menu-${youtubeItemKey(item)}`}
											menuItems={menu(item)}
										/>
									)}
								</View>
							)}
							ListEmptyComponent={
								<Text style={styles.message}>
									{subscriptions
										? '这一页没有关注音乐人的新歌或 MV，可继续加载更多。'
										: '暂无内容，试试刷新或切换分类'}
								</Text>
							}
							onEndReached={() => {
								if (
									feed.hasNextPage &&
									!feed.isFetchingNextPage &&
									!feed.isFetchNextPageError
								)
									void feed.fetchNextPage()
							}}
							onEndReachedThreshold={0.5}
							ListFooterComponent={
								feed.isFetchingNextPage ? (
									<ActivityIndicator />
								) : feed.hasNextPage ? (
									<Button onPress={() => void feed.fetchNextPage()}>
										{feed.isFetchNextPageError
											? '加载更多失败，点击重试'
											: '加载更多'}
									</Button>
								) : undefined
							}
						/>
					)}
				</>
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
	search: { margin: 16, marginBottom: 8 },
	suggestions: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 8,
		paddingHorizontal: 16,
	},
	description: { padding: 16 },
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
