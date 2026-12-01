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

import ActivityIndicator from '@/components/common/ActivityIndicator'
import ThemedRefreshControl, {
	ThemedRefreshListHeader,
} from '@/components/theme/ThemedRefreshControl'
import { TrackList } from '@/features/playlist/remote/components/RemoteTrackList'
import { useTrackSelection } from '@/features/playlist/remote/hooks/useTrackSelection'
import { SearchUserHeader } from '@/features/playlist/remote/search-result/components/SearchUserHeader'
import { useSearchInteractions } from '@/features/playlist/remote/search-result/hooks/useSearchInteractions'
import {
	PlaylistTrackListSkeleton,
	TrackListItemSkeletonGroup,
} from '@/features/playlist/skeletons/PlaylistSkeleton'
import { youtubeCloudKey } from '@/features/youtube/keys'
import { YouTubeMusicContent } from '@/features/youtube/YouTubeMusicContent'
import { useSearchResults } from '@/hooks/queries/bilibili/search'
import { useScreenTransitionReady } from '@/hooks/router/useScreenTransitionReady'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { useDoubleTapScrollToTop } from '@/hooks/ui/useDoubleTapScrollToTop'
import { MAX_WIDTH } from '@/hooks/ui/useResponsiveLayout'
import { queryClient } from '@/lib/config/queryClient'
import type { BilibiliSearchVideo } from '@/types/apis/bilibili'
import type { BilibiliTrack, Track } from '@/types/core/media'
import { formatMMSSToSeconds } from '@/utils/time'

const mapApiItemToTrack = (apiItem: BilibiliSearchVideo): BilibiliTrack => {
	return {
		id: apiItem.aid,
		uniqueKey: `bilibili::${apiItem.bvid}`,
		source: 'bilibili',
		title: apiItem.title.replace(/<em[^>]*>|<\/em>/g, ''),
		artist: {
			id: apiItem.mid,
			name: apiItem.author,
			remoteId: apiItem.mid.toString(),
			source: 'bilibili',
			createdAt: new Date(apiItem.senddate),
			updatedAt: new Date(apiItem.senddate),
		},
		coverUrl: `https:${apiItem.pic}`,
		duration: apiItem.duration ? formatMMSSToSeconds(apiItem.duration) : 0,
		createdAt: new Date(apiItem.senddate),
		updatedAt: new Date(apiItem.senddate),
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
	const isListReady = useScreenTransitionReady()
	const { colors } = useTheme()
	const { query } = useLocalSearchParams<{ query: string }>()
	const router = useRouter()

	const { selected, selectMode, toggle, enterSelectMode } = useTrackSelection()

	const selection = useMemo(
		() => ({
			active: selectMode,
			selected,
			toggle,
			enter: enterSelectMode,
		}),
		[selectMode, selected, toggle, enterSelectMode],
	)

	const [source, setSource] = useState('all')
	const [refreshing, setRefreshing] = useState(false)
	const openModal = useModalStore((state) => state.open)

	const { listRef, handleDoubleTap } = useDoubleTapScrollToTop()

	const {
		data: searchData,
		isPending: isPendingSearchData,
		isError: isErrorSearchData,
		hasNextPage,
		isFetchingNextPage,
		refetch,
		fetchNextPage,
	} = useSearchResults(query)

	const { trackMenuItems, playTrack } = useSearchInteractions()

	const uniqueSearchData = useMemo(() => {
		if (!searchData?.pages) {
			return []
		}

		const allTracks = searchData.pages.flatMap((page) => page.result)

		const uniqueMap = new Map(
			allTracks.map((track) => [
				track.bvid,
				{
					...track,
					title: decode(track.title),
				},
			]),
		)

		const uniqueTracks = [...uniqueMap.values()]

		return uniqueTracks.map(mapApiItemToTrack)
	}, [searchData])

	if (!isListReady) {
		return <PlaylistTrackListSkeleton animate={isListReady} />
	}

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header elevated>
				<Appbar.Content
					title={
						selectMode
							? `已选择\u2009${selected.size}\u2009首`
							: `搜索结果\u2009-\u2009${query}`
					}
					onPress={handleDoubleTap}
				/>
				{selectMode ? (
					<>
						<Appbar.Action
							testID='remote-playlist-batch-add'
							icon='playlist-plus'
							onPress={() => {
								const payloads = []

								for (const id of selected) {
									const track = uniqueSearchData.find((t) => t.id === id)

									if (track) {
										payloads.push({
											track: track as Track,
											artist: track.artist!,
										})
									}
								}

								openModal('BatchAddTracksToLocalPlaylist', {
									payloads,
								})
							}}
						/>
					</>
				) : (
					<Appbar.BackAction onPress={() => router.back()} />
				)}
			</Appbar.Header>

			{Platform.OS === 'android' && !selectMode ? (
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
			) : null}
			<View style={styles.listContainer}>
				{source === 'youtube' ? (
					<YouTubeMusicContent
						key={query}
						mode='search'
						query={query}
					/>
				) : (
					<TrackList
						listRef={listRef}
						tracks={uniqueSearchData ?? []}
						playTrack={playTrack}
						trackMenuItems={trackMenuItems}
						selection={selection}
						onEndReached={hasNextPage ? () => fetchNextPage() : undefined}
						hasNextPage={hasNextPage}
						isFetchingNextPage={isFetchingNextPage}
						ListHeaderComponent={
							<ThemedRefreshListHeader refreshing={refreshing}>
								<SearchUserHeader query={query} />
								{source === 'all' && !selectMode ? (
									<YouTubeMusicContent
										key={query}
										mode='search'
										query={query}
										inline
										preview={3}
										title='YouTube Music'
										onMore={() => setSource('youtube')}
									/>
								) : null}
								<Text
									variant='titleMedium'
									style={styles.videoSectionTitle}
								>
									Bilibili
								</Text>
							</ThemedRefreshListHeader>
						}
						refreshControl={
							<ThemedRefreshControl
								refreshing={refreshing}
								onRefresh={async () => {
									setRefreshing(true)

									try {
										await Promise.all([
											refetch(),
											queryClient.invalidateQueries({
												queryKey: [...youtubeCloudKey],
												predicate: (entry) => entry.queryKey.includes(query),
											}),
										])
									} finally {
										setRefreshing(false)
									}
								}}
								colors={[colors.primary]}
								progressViewOffset={50}
							/>
						}
						ListEmptyComponent={
							isPendingSearchData ? (
								<View>
									<View style={styles.videoLoadingRow}>
										<Text
											variant='titleMedium'
											style={[
												styles.videoSectionTitle,
												{ color: colors.onSurface },
											]}
										>
											相关视频
										</Text>
										<ActivityIndicator
											size='small'
											style={{ marginLeft: 8 }}
										/>
									</View>
									<TrackListItemSkeletonGroup
										count={10}
										animate
									/>
								</View>
							) : isErrorSearchData ? (
								<View>
									<Text style={styles.emptyListText}>Bilibili 搜索失败</Text>
									<Button onPress={() => void refetch()}>
										重试 Bilibili 搜索
									</Button>
								</View>
							) : (
								<Text
									style={[
										styles.emptyListText,
										{ color: colors.onSurfaceVariant },
									]}
								>
									没有找到与&thinsp;&ldquo;{query}&rdquo;&thinsp;相关的内容
								</Text>
							)
						}
					/>
				)}
			</View>
		</View>
	)
}

const styles = StyleSheet.create({
	sourceTabs: { marginHorizontal: 16, marginBottom: 8 },
	container: {
		flex: 1,
	},
	listContainer: {
		flex: 1,
		width: '100%',
		maxWidth: MAX_WIDTH.content,
		alignSelf: 'center',
	},
	emptyListText: {
		paddingVertical: 32,
		textAlign: 'center',
	},
	videoLoadingRow: {
		flexDirection: 'row',
		alignItems: 'center',
		paddingHorizontal: 16,
		marginTop: 18,
		marginBottom: 4,
	},
	videoSectionTitle: {
		fontWeight: 'bold',
	},
})
