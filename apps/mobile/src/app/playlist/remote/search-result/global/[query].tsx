import { LegendList } from '@legendapp/list/react-native'
import { useLocalSearchParams, useRouter } from 'expo-router'
import { decode } from 'he'
import { useMemo, useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import {
	Appbar,
	Button,
	SegmentedButtons,
	Text,
	useTheme,
} from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import ThemedRefreshControl from '@/components/theme/ThemedRefreshControl'
import { SearchUserHeader } from '@/features/playlist/remote/search-result/components/SearchUserHeader'
import { UnifiedTrackRow } from '@/features/vv/components/UnifiedTrackRow'
import { unifiedPlaylistPayloads } from '@/features/vv/playlistPayloads'
import {
	toUnifiedBilibiliTrack,
	toUnifiedYouTubeTrack,
	type UnifiedMusicTrack,
} from '@/features/vv/types'
import { useUnifiedTrackActions } from '@/features/vv/useUnifiedTrackActions'
import { useEnrichYouTubeTrackTags } from '@/features/vv/youtubeTagEnrichment'
import { youtubeItemKey } from '@/features/youtube/parsers'
import { useYouTubeMusicSearch } from '@/features/youtube/search'
import { YouTubeCollectionShelf } from '@/features/youtube/YouTubeCollectionShelf'
import { useSearchResults } from '@/hooks/queries/bilibili/search'
import usePreventRemove from '@/hooks/router/usePreventRemove'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { useDoubleTapScrollToTop } from '@/hooks/ui/useDoubleTapScrollToTop'
import { useNowPlayingBar } from '@/hooks/ui/useNowPlayingBar'
import { MAX_WIDTH } from '@/hooks/ui/useResponsiveLayout'
import type { BilibiliSearchVideo } from '@/types/apis/bilibili'
import type { BilibiliTrack } from '@/types/core/media'
import { formatMMSSToSeconds } from '@/utils/time'

const mapApiItemToTrack = (apiItem: BilibiliSearchVideo): BilibiliTrack => {
	return {
		id: apiItem.aid,
		uniqueKey: `bilibili::${apiItem.bvid}`,
		source: 'bilibili',
		title: decode(apiItem.title).replace(/<em[^>]*>|<\/em>/g, ''),
		artist: {
			id: apiItem.mid,
			name: apiItem.author,
			remoteId: apiItem.mid.toString(),
			source: 'bilibili',
			createdAt: new Date(apiItem.senddate * 1000),
			updatedAt: new Date(apiItem.senddate * 1000),
		},
		coverUrl: apiItem.pic.startsWith('//')
			? `https:${apiItem.pic}`
			: apiItem.pic,
		duration: apiItem.duration ? formatMMSSToSeconds(apiItem.duration) : 0,
		createdAt: new Date(apiItem.senddate * 1000),
		updatedAt: new Date(apiItem.senddate * 1000),
		titleHtml: apiItem.title,
		bilibiliMetadata: {
			bvid: apiItem.bvid,
			cid: null,
			isMultiPage: false,
			videoIsValid: true,
		},
	}
}

export default function SearchResultsPage() {
	const { query } = useLocalSearchParams<{ query: string }>()

	return (
		<SearchResultsContent
			key={query}
			query={query}
		/>
	)
}

function SearchResultsContent({ query }: { query: string }) {
	useNowPlayingBar()
	const { colors } = useTheme()
	const insets = useSafeAreaInsets()
	const router = useRouter()

	const [source, setSource] = useState(
		Platform.OS === 'android' ? 'all' : 'bilibili',
	)

	const [refreshing, setRefreshing] = useState(false)
	const [selected, setSelected] = useState(new Set<string>())
	const [selectMode, setSelectMode] = useState(false)
	const openModal = useModalStore((state) => state.open)
	const { listRef, handleDoubleTap } = useDoubleTapScrollToTop()
	const bili = useSearchResults(query)
	const youtube = useYouTubeMusicSearch(query)
	const actions = useUnifiedTrackActions()
	const showBili = source !== 'youtube'
	const showYouTube = Platform.OS === 'android' && source !== 'bilibili'

	const biliTracks = useMemo(() => {
		const unique = new Map(
			(bili.data?.pages.flatMap((page) => page.result) ?? []).map((item) => [
				item.bvid,
				item,
			]),
		)

		return Array.from(unique.values(), (item) =>
			toUnifiedBilibiliTrack(mapApiItemToTrack(item)),
		)
	}, [bili.data])

	const youtubeItems = useMemo(
		() =>
			Array.from(
				new Map(
					(youtube.data?.pages.flatMap((page) => page.items) ?? []).map(
						(item) => [youtubeItemKey(item), item],
					),
				).values(),
			),
		[youtube.data],
	)

	const youtubeTracks = useMemo(
		() =>
			youtubeItems.flatMap((item) =>
				item.kind === 'song' ? [toUnifiedYouTubeTrack(item)] : [],
			),
		[youtubeItems],
	)

	useEnrichYouTubeTrackTags(showYouTube ? youtubeTracks : [])

	const collections = youtubeItems.flatMap((item) =>
		item.kind !== 'song' ? [item] : [],
	)

	const allTracks = useMemo(() => {
		const mixed: UnifiedMusicTrack[] = []

		for (
			let index = 0;
			index < Math.max(biliTracks.length, youtubeTracks.length);
			index++
		) {
			if (biliTracks[index]) mixed.push(biliTracks[index])

			if (youtubeTracks[index]) mixed.push(youtubeTracks[index])
		}

		return mixed
	}, [biliTracks, youtubeTracks])

	const tracks =
		source === 'bilibili'
			? biliTracks
			: source === 'youtube'
				? youtubeTracks
				: allTracks

	const isPending =
		(showBili && bili.isPending) || (showYouTube && youtube.isPending)

	const hasNextPage =
		(showBili && bili.hasNextPage) || (showYouTube && youtube.hasNextPage)

	const isFetchingNextPage =
		(showBili && bili.isFetchingNextPage) ||
		(showYouTube && youtube.isFetchingNextPage)

	const toggle = (key: string) =>
		setSelected((previous) => {
			const next = new Set(previous)

			if (next.has(key)) next.delete(key)
			else next.add(key)

			return next
		})

	const cancelSelection = () => {
		setSelectMode(false)
		setSelected(new Set())
	}

	usePreventRemove(selectMode, cancelSelection)

	const loadMore = (retry = false) => {
		if (
			showBili &&
			bili.hasNextPage &&
			!bili.isFetching &&
			(retry || !bili.isFetchNextPageError)
		)
			void bili.fetchNextPage()

		if (
			showYouTube &&
			youtube.hasNextPage &&
			!youtube.isFetching &&
			(retry || !youtube.isFetchNextPageError)
		)
			void youtube.fetchNextPage()
	}

	const refresh = async () => {
		setRefreshing(true)

		try {
			await Promise.all([
				showBili ? bili.refetch() : undefined,
				showYouTube ? youtube.refetch() : undefined,
			])
		} finally {
			setRefreshing(false)
		}
	}

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header elevated>
				<Appbar.BackAction
					onPress={selectMode ? cancelSelection : () => router.back()}
				/>
				<Appbar.Content
					title={
						selectMode ? `已选择 ${selected.size} 首` : `搜索结果 - ${query}`
					}
					onPress={handleDoubleTap}
				/>
				{selectMode && (
					<>
						<Appbar.Action
							icon='select-all'
							accessibilityLabel='全选当前结果'
							onPress={() =>
								setSelected(
									(previous) =>
										new Set([
											...previous,
											...tracks.map((item) => item.uniqueKey),
										]),
								)
							}
						/>
						<Appbar.Action
							testID='remote-playlist-batch-add'
							icon='playlist-plus'
							accessibilityLabel='批量加入本地歌单'
							disabled={selected.size === 0}
							onPress={() =>
								openModal('BatchAddTracksToLocalPlaylist', {
									payloads: unifiedPlaylistPayloads(
										allTracks.filter((item) => selected.has(item.uniqueKey)),
									),
								})
							}
						/>
					</>
				)}
			</Appbar.Header>
			{Platform.OS === 'android' && (
				<SegmentedButtons
					style={styles.sourceTabs}
					value={source}
					onValueChange={setSource}
					buttons={[
						{ value: 'all', label: '全部', testID: 'search-source-all' },
						{
							value: 'bilibili',
							label: 'Bilibili',
							testID: 'search-source-bilibili',
						},
						{
							value: 'youtube',
							label: 'YT Music',
							testID: 'search-source-youtube',
						},
					]}
				/>
			)}
			<LegendList
				ref={listRef}
				data={tracks}
				keyExtractor={(item) => item.uniqueKey}
				extraData={{ selected, selectMode, actions }}
				style={styles.list}
				contentContainerStyle={{ paddingBottom: insets.bottom + 100 }}
				estimatedItemSize={100}
				recycleItems
				maintainVisibleContentPosition={false}
				renderItem={({ item }) => (
					<UnifiedTrackRow
						item={item}
						onPress={(track) => {
							void actions.playNow(track).catch(() => undefined)
						}}
						menuItems={actions.buildMenuItems(item)}
						selectMode={selectMode}
						isSelected={selected.has(item.uniqueKey)}
						onToggleSelected={toggle}
						onLongPress={(track) => {
							setSelectMode(true)
							toggle(track.uniqueKey)
						}}
					/>
				)}
				ListHeaderComponent={
					<View>
						{showBili && <SearchUserHeader query={query} />}
						{showYouTube && (
							<YouTubeCollectionShelf
								title='YT Music · 歌手 / 专辑 / 歌单'
								items={collections}
							/>
						)}
						{showBili && bili.isError && (
							<Button
								onPress={() =>
									void (bili.isFetchNextPageError
										? bili.fetchNextPage()
										: bili.refetch())
								}
							>
								Bilibili 加载失败，点击重试
							</Button>
						)}
						{showYouTube && youtube.isError && (
							<Button
								onPress={() =>
									void (youtube.isFetchNextPageError
										? youtube.fetchNextPage()
										: youtube.refetch())
								}
							>
								YT Music 加载失败，点击重试
							</Button>
						)}
						{isPending && tracks.length > 0 && <ActivityIndicator />}
						<Text
							variant='titleMedium'
							style={styles.trackHeading}
						>
							{source === 'bilibili' ? '相关视频' : '相关歌曲 / 视频'}
						</Text>
					</View>
				}
				ListEmptyComponent={
					isPending ? (
						<ActivityIndicator style={styles.message} />
					) : (
						<Text style={styles.message}>没有找到相关曲目</Text>
					)
				}
				refreshControl={
					<ThemedRefreshControl
						refreshing={refreshing}
						onRefresh={() => void refresh()}
					/>
				}
				onEndReached={() => loadMore()}
				onEndReachedThreshold={0.4}
				ListFooterComponent={
					isFetchingNextPage ? (
						<ActivityIndicator />
					) : hasNextPage ? (
						<Button onPress={() => loadMore(true)}>加载更多</Button>
					) : null
				}
			/>
		</View>
	)
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	sourceTabs: { marginHorizontal: 16, marginBottom: 8 },
	list: {
		flex: 1,
		width: '100%',
		maxWidth: MAX_WIDTH.content,
		alignSelf: 'center',
	},
	trackHeading: {
		paddingHorizontal: 16,
		paddingTop: 16,
		paddingBottom: 8,
		fontWeight: 'bold',
	},
	message: { padding: 32, textAlign: 'center' },
})
