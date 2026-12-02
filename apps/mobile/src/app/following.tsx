import { LegendList } from '@legendapp/list/react-native'
import { Image } from 'expo-image'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
	RefreshControl,
	ScrollView,
	StyleSheet,
	View,
	Platform,
} from 'react-native'
import {
	Appbar,
	Avatar,
	Button as PaperButton,
	Chip,
	Searchbar,
	SegmentedButtons,
	Text,
	TouchableRipple,
	useTheme,
} from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import Button from '@/components/common/Button'
import { FollowingGroupsSkeleton } from '@/features/following/components/FollowingGroupsSkeleton'
import { FollowingListItem } from '@/features/following/components/FollowingListItem'
import { FollowingListSkeleton } from '@/features/following/components/FollowingListSkeleton'
import {
	getSubscribedArtistList,
	subscribeYouTubeArtist,
	youtubeCloudKey,
} from '@/features/youtube/api'
import type { YouTubeCollectionItem } from '@/features/youtube/types'
import {
	useYouTubeAccount,
	YouTubeAccountDialog,
} from '@/features/youtube/YouTubeAccountDialog'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import {
	useBilibiliRelationAccount,
	useFollowingGroups,
	useInfiniteFollowings,
} from '@/hooks/queries/bilibili/relations'
import { useScreenTransitionReady } from '@/hooks/router/useScreenTransitionReady'
import useAppStore from '@/hooks/stores/useAppStore'
import { useNowPlayingBar } from '@/hooks/ui/useNowPlayingBar'
import { useDebouncedValue } from '@/hooks/utils/useDebouncedValue'
import { useTracedMutation, useTracedQuery } from '@/hooks/utils/useTracedQuery'
import { queryClient } from '@/lib/config/queryClient'
import { toastAndLogError } from '@/utils/error-handling'
import toast from '@/utils/toast'

function YouTubeFollowingContent() {
	const router = useRouter()
	const { colors } = useTheme()
	const insets = useSafeAreaInsets()
	const haveTrack = useCurrentTrack()
	const { data: account, isPending: accountPending } = useYouTubeAccount()
	const [accountVisible, setAccountVisible] = useState(false)
	const [searchQuery, setSearchQuery] = useState('')
	const keyword = useDebouncedValue(searchQuery.trim().toLocaleLowerCase())

	const artists = useTracedQuery({
		span: { name: 'youtube.following.artists' },
		queryKey: [
			...youtubeCloudKey,
			'subscribed-artists',
			account?.revision ?? 'guest',
		],
		queryFn: ({ signal }) => getSubscribedArtistList(signal),
		enabled: !!account,
		staleTime: 5 * 60 * 1000,
	})

	const refetch = artists.refetch

	useFocusEffect(
		useCallback(() => {
			if (account) void refetch()
		}, [account, refetch]),
	)

	const unsubscribe = useTracedMutation({
		span: { name: 'youtube.following.unsubscribe' },
		mutationFn: (artist: YouTubeCollectionItem) =>
			subscribeYouTubeArtist(artist.browseId, false),
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: youtubeCloudKey })
			toast.success('已取消关注')
		},
		onError: (error) =>
			toastAndLogError('取消关注失败，请重试', error, 'YouTube.Following'),
	})

	const filteredArtists = useMemo(
		() =>
			artists.data?.artists.filter(
				(artist) =>
					!keyword ||
					`${artist.title} ${artist.subtitle}`
						.toLocaleLowerCase()
						.includes(keyword),
			) ?? [],
		[artists.data, keyword],
	)

	return (
		<View style={styles.container}>
			{accountPending ? (
				<FollowingListSkeleton />
			) : !account ? (
				<View style={styles.state}>
					<Text>连接 YouTube Music 账号后查看已关注歌手</Text>
					<Button
						testID='youtube-following-login'
						mode='contained'
						icon='youtube'
						onPress={() => setAccountVisible(true)}
					>
						连接 YouTube Music
					</Button>
				</View>
			) : (
				<>
					<View style={styles.filters}>
						<Searchbar
							testID='youtube-following-search'
							mode='bar'
							placeholder='搜索已关注的歌手'
							value={searchQuery}
							onChangeText={setSearchQuery}
							onClearIconPress={() => setSearchQuery('')}
						/>
						<Text
							variant='labelMedium'
							style={styles.count}
						>
							已关注 · {artists.data?.artists.length ?? 0}
						</Text>
					</View>
					{artists.isPending ? (
						<FollowingListSkeleton />
					) : artists.isError && !artists.data ? (
						<View style={styles.state}>
							<Text>加载关注歌手失败</Text>
							<Button onPress={() => void refetch()}>重试</Button>
						</View>
					) : (
						<LegendList
							data={filteredArtists}
							style={styles.list}
							estimatedItemSize={88}
							recycleItems
							maintainVisibleContentPosition={false}
							keyboardShouldPersistTaps='handled'
							keyboardDismissMode='on-drag'
							keyExtractor={(artist) => artist.browseId}
							contentContainerStyle={{
								paddingBottom: insets.bottom + (haveTrack ? 86 : 16),
							}}
							renderItem={({ item }) => (
								<View
									style={[
										styles.artistCard,
										{ backgroundColor: colors.surfaceVariant },
									]}
								>
									<TouchableRipple
										style={styles.artistLink}
										testID={`youtube-following-${item.browseId}`}
										accessibilityRole='button'
										accessibilityLabel={`查看歌手 ${item.title}`}
										onPress={() =>
											router.push({
												pathname: '/youtube-music',
												params: {
													kind: 'artist',
													browseId: item.browseId,
													title: item.title,
												},
											})
										}
									>
										<View style={styles.artistInfo}>
											{item.coverUrl ? (
												<Image
													source={item.coverUrl}
													style={styles.artistAvatar}
													recyclingKey={item.browseId}
												/>
											) : (
												<Avatar.Icon
													size={48}
													icon='account-music'
												/>
											)}
											<View style={styles.artistText}>
												<Text
													variant='titleMedium'
													numberOfLines={1}
												>
													{item.title}
												</Text>
												<Text
													variant='bodySmall'
													numberOfLines={1}
													style={{ color: colors.onSurfaceVariant }}
												>
													{item.subtitle || 'YouTube Music 歌手'}
												</Text>
											</View>
										</View>
									</TouchableRipple>
									<PaperButton
										compact
										disabled={unsubscribe.isPending}
										accessibilityLabel={`取消关注 ${item.title}`}
										onPress={() => unsubscribe.mutate(item)}
									>
										取消关注
									</PaperButton>
								</View>
							)}
							ListHeaderComponent={
								artists.isError ? (
									<Button onPress={() => void refetch()}>
										刷新失败，点击重试
									</Button>
								) : null
							}
							ListEmptyComponent={
								<Text style={styles.count}>
									{keyword
										? '没有找到匹配的歌手'
										: '还没有关注歌手，去发现喜欢的音乐人吧'}
								</Text>
							}
							refreshControl={
								<RefreshControl
									refreshing={artists.isRefetching}
									colors={[colors.primary]}
									onRefresh={() => void refetch()}
								/>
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

function BilibiliFollowingContent() {
	const isListReady = useScreenTransitionReady()
	const router = useRouter()
	const { colors } = useTheme()
	const insets = useSafeAreaInsets()
	const haveTrack = useCurrentTrack()
	const hasCookie = useAppStore((state) => state.hasBilibiliCookie())
	const [refreshing, setRefreshing] = useState(false)
	const [searchQuery, setSearchQuery] = useState('')
	const keyword = useDebouncedValue(searchQuery.trim())
	const isSearchPending = searchQuery.trim() !== keyword
	const isSearching = searchQuery.trim().length > 0 || keyword.length > 0
	const [selectedTagId, setSelectedTagId] = useState(-20)
	const groups = useFollowingGroups()

	const selectedGroup = groups.data?.find(
		(group) => group.tagid === selectedTagId,
	)

	const tagId = keyword ? -20 : (selectedGroup?.tagid ?? -20)

	const {
		data,
		isPending,
		isError,
		error,
		refetch,
		fetchNextPage,
		hasNextPage,
		isFetching,
		isFetchingNextPage,
		isFetchNextPageError,
	} = useInfiniteFollowings(keyword, tagId, !isSearchPending)

	const account = useBilibiliRelationAccount()

	const [followingCount, setFollowingCount] = useState<{
		account: string | null
		total: number
	} | null>(null)

	// 切换分组后仍显示全部关注数量，不把分组人数当成总人数。
	useEffect(() => {
		const total = data?.pages[0].total

		if (keyword || tagId !== -20 || total === undefined) return
		setFollowingCount((previous) =>
			previous?.account === account && previous.total === total
				? previous
				: { account, total },
		)
	}, [account, data, keyword, tagId])

	const totalFollowings =
		tagId === -20 && !keyword
			? data?.pages[0].total
			: followingCount?.account === account
				? followingCount.total
				: undefined

	const refetchGroups = groups.refetch
	useFocusEffect(
		useCallback(() => {
			if (hasCookie && !isSearchPending) void refetch()
		}, [hasCookie, isSearchPending, refetch]),
	)
	useFocusEffect(
		useCallback(() => {
			if (hasCookie) void refetchGroups()
		}, [hasCookie, refetchGroups]),
	)

	const followings = useMemo(() => {
		const users = data?.pages.flatMap((page) => page.list ?? []) ?? []

		return [...new Map(users.map((user) => [user.mid, user])).values()]
	}, [data])

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			{hasCookie && (
				<View style={styles.filters}>
					<Searchbar
						mode='bar'
						placeholder='搜索全部关注的 UP 主'
						value={searchQuery}
						onChangeText={setSearchQuery}
						onClearIconPress={() => setSearchQuery('')}
					/>
					{!isSearching && (
						<>
							{groups.isPending ? (
								<FollowingGroupsSkeleton animate={isListReady} />
							) : (
								<ScrollView
									horizontal
									showsHorizontalScrollIndicator={false}
									contentContainerStyle={styles.groups}
								>
									<Chip
										testID='following-group-all'
										selected={tagId === -20}
										onPress={() => setSelectedTagId(-20)}
									>
										全部关注
										{totalFollowings !== undefined
											? ` · ${totalFollowings}`
											: ''}
									</Chip>
									{groups.data?.flatMap((group) =>
										group.tagid === -20
											? []
											: [
													<Chip
														testID='following-group'
														key={group.tagid}
														selected={tagId === group.tagid}
														onPress={() => setSelectedTagId(group.tagid)}
													>
														{group.name} · {group.count}
													</Chip>,
												],
									)}
								</ScrollView>
							)}
							{groups.isError && (
								<Button
									testID='following-groups-retry'
									onPress={() => void refetchGroups()}
								>
									分组加载失败，重试
								</Button>
							)}
						</>
					)}
				</View>
			)}
			{!hasCookie ? (
				<View style={styles.state}>
					<Text>登录 Bilibili 账号后查看我的关注</Text>
					<Button
						testID='following-login'
						mode='contained'
						onPress={() => router.navigate('/settings/bilibili-account')}
					>
						登录
					</Button>
				</View>
			) : !isListReady || isPending || isSearchPending ? (
				<FollowingListSkeleton />
			) : isError && !data ? (
				<View style={styles.state}>
					<Text>加载关注列表失败</Text>
					<Text style={styles.error}>{error.message}</Text>
					<Button
						testID='following-retry'
						onPress={() => void refetch()}
					>
						重试
					</Button>
				</View>
			) : (
				<LegendList
					key={`${tagId}:${keyword}`}
					data={followings}
					style={styles.list}
					maintainVisibleContentPosition={false}
					recycleItems
					estimatedItemSize={72}
					keyboardShouldPersistTaps='handled'
					keyboardDismissMode='on-drag'
					keyExtractor={(item) => item.mid.toString()}
					contentContainerStyle={{
						paddingBottom: insets.bottom + (haveTrack ? 70 : 16),
					}}
					renderItem={({ item }) => <FollowingListItem user={item} />}
					ListHeaderComponent={
						isError && !isFetchNextPageError ? (
							<Button
								testID='following-refresh-retry'
								onPress={() => void refetch()}
							>
								刷新失败，点击重试
							</Button>
						) : null
					}
					ListEmptyComponent={
						<Text style={styles.count}>
							{keyword
								? '没有找到匹配的 UP 主'
								: tagId === -20
									? '还没有关注 UP 主'
									: '该分组暂无 UP 主'}
						</Text>
					}
					ListFooterComponent={
						isFetchingNextPage ? (
							<ActivityIndicator style={styles.count} />
						) : isFetchNextPageError ? (
							<Button
								testID='following-load-more-retry'
								onPress={() => void fetchNextPage()}
							>
								加载更多失败，重试
							</Button>
						) : null
					}
					onEndReachedThreshold={0.3}
					onEndReached={() => {
						if (hasNextPage && !isFetching && !isFetchNextPageError)
							void fetchNextPage()
					}}
					refreshControl={
						<RefreshControl
							refreshing={refreshing}
							colors={[colors.primary]}
							onRefresh={async () => {
								setRefreshing(true)
								await Promise.all([refetch(), refetchGroups()]).finally(() =>
									setRefreshing(false),
								)
							}}
						/>
					}
				/>
			)}
		</View>
	)
}

export default function FollowingPage() {
	useNowPlayingBar()
	const router = useRouter()
	const { colors } = useTheme()
	const [source, setSource] = useState('bilibili')

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header elevated>
				<Appbar.BackAction onPress={() => router.back()} />
				<Appbar.Content title='我的关注' />
			</Appbar.Header>
			{Platform.OS === 'android' ? (
				<SegmentedButtons
					style={styles.sourceTabs}
					value={source}
					onValueChange={setSource}
					buttons={[
						{
							value: 'bilibili',
							label: 'Bilibili',
							testID: 'following-source-bilibili',
						},
						{
							value: 'youtube',
							label: 'YouTube Music',
							testID: 'following-source-youtube',
						},
					]}
				/>
			) : null}
			{source === 'youtube' ? (
				<YouTubeFollowingContent />
			) : (
				<BilibiliFollowingContent />
			)}
		</View>
	)
}

const styles = StyleSheet.create({
	artistCard: {
		flexDirection: 'row',
		alignItems: 'center',
		marginHorizontal: 16,
		marginBottom: 8,
		paddingRight: 4,
		borderRadius: 16,
	},
	artistLink: { flex: 1, borderRadius: 16 },
	artistInfo: {
		flexDirection: 'row',
		alignItems: 'center',
		padding: 12,
		gap: 12,
	},
	artistAvatar: { width: 48, height: 48, borderRadius: 24 },
	artistText: { flex: 1, minWidth: 0, gap: 4 },
	container: { flex: 1 },
	sourceTabs: { marginHorizontal: 16, marginBottom: 8 },
	list: { flex: 1 },
	filters: { paddingHorizontal: 16, gap: 4, marginTop: 8 },
	groups: { gap: 8, paddingVertical: 4 },
	state: {
		flex: 1,
		justifyContent: 'center',
		alignItems: 'center',
		gap: 16,
		padding: 24,
	},
	error: { textAlign: 'center' },
	count: { padding: 16 },
})
