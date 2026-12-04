import { LegendList } from '@legendapp/list/react-native'
import type { ReactNode } from 'react'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Button, Text } from 'react-native-paper'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import ThemedRefreshControl from '@/components/theme/ThemedRefreshControl'
import { UnifiedTrackRow } from '@/features/vv/components/UnifiedTrackRow'
import { unifiedPlaylistPayloads } from '@/features/vv/playlistPayloads'
import type { UnifiedMusicTrack } from '@/features/vv/types'
import { useUnifiedTrackActions } from '@/features/vv/useUnifiedTrackActions'
import { useEnrichYouTubeTrackTags } from '@/features/vv/youtubeTagEnrichment'
import { useModalStore } from '@/hooks/stores/useModalStore'

export function UnifiedFeedList({
	tracks,
	header,
	isPending,
	isError,
	refreshing,
	refetch,
	hasNextPage = false,
	isFetchingNextPage = false,
	fetchNextPage,
}: {
	tracks: UnifiedMusicTrack[]
	header: ReactNode
	isPending: boolean
	isError: boolean
	refreshing: boolean
	refetch: () => void
	hasNextPage?: boolean
	isFetchingNextPage?: boolean
	fetchNextPage?: () => void
}) {
	const enrichedTracks = useEnrichYouTubeTrackTags(tracks)
	const actions = useUnifiedTrackActions()
	const open = useModalStore((state) => state.open)
	const [selected, setSelected] = useState(new Set<string>())
	const [selectMode, setSelectMode] = useState(false)

	const toggle = (key: string) =>
		setSelected((previous) => {
			const next = new Set(previous)

			if (next.has(key)) next.delete(key)
			else next.add(key)

			return next
		})

	return (
		<LegendList
			data={enrichedTracks}
			keyExtractor={(item) => item.uniqueKey}
			extraData={{ selected, selectMode, actions }}
			recycleItems
			contentContainerStyle={styles.content}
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
						setSelected(new Set([track.uniqueKey]))
					}}
				/>
			)}
			ListHeaderComponent={
				<View style={styles.header}>
					{header}
					{selectMode && (
						<View style={styles.selection}>
							<Text>已选 {selected.size} 首</Text>
							<Button
								onPress={() =>
									setSelected(new Set(tracks.map((item) => item.uniqueKey)))
								}
							>
								全选
							</Button>
							<Button
								disabled={selected.size === 0}
								onPress={() =>
									open('BatchAddTracksToLocalPlaylist', {
										payloads: unifiedPlaylistPayloads(
											tracks.filter((track) => selected.has(track.uniqueKey)),
										),
									})
								}
							>
								加入歌单
							</Button>
							<Button
								onPress={() => {
									setSelectMode(false)
									setSelected(new Set())
								}}
							>
								取消
							</Button>
						</View>
					)}
				</View>
			}
			ListEmptyComponent={
				isPending ? (
					<ActivityIndicator />
				) : (
					<View style={styles.empty}>
						<Text>
							{isError
								? '推荐加载失败，请重试'
								: '暂时没有歌曲，试试其他场景或来源'}
						</Text>
						<Button
							onPress={() => {
								refetch()
							}}
						>
							刷新
						</Button>
					</View>
				)
			}
			refreshControl={
				<ThemedRefreshControl
					refreshing={refreshing}
					onRefresh={() => {
						refetch()
					}}
				/>
			}
			onEndReached={() => {
				if (hasNextPage && !isFetchingNextPage) fetchNextPage?.()
			}}
			onEndReachedThreshold={0.4}
			ListFooterComponent={
				isFetchingNextPage ? (
					<ActivityIndicator />
				) : hasNextPage ? (
					<Button onPress={fetchNextPage}>加载更多</Button>
				) : null
			}
		/>
	)
}

const styles = StyleSheet.create({
	content: { paddingBottom: 130 },
	header: { gap: 16, paddingBottom: 12 },
	selection: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		alignItems: 'center',
		paddingHorizontal: 16,
	},
	empty: { alignItems: 'center', padding: 32, gap: 12 },
})
