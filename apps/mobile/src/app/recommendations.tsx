import { useRouter } from 'expo-router'
import { useMemo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Appbar, Button, Text, useTheme } from 'react-native-paper'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import ThemedRefreshControl, {
	ThemedRefreshIndicator,
} from '@/components/theme/ThemedRefreshControl'
import { TrackList } from '@/features/playlist/remote/components/RemoteTrackList'
import { usePlaylistMenu } from '@/features/playlist/remote/hooks/usePlaylistMenu'
import { useRemotePlaylist } from '@/features/playlist/remote/hooks/useRemotePlaylist'
import { useTrackSelection } from '@/features/playlist/remote/hooks/useTrackSelection'
import { youtubeCloudKey } from '@/features/youtube/keys'
import { YouTubeMusicContent } from '@/features/youtube/YouTubeMusicContent'
import { useBilibiliMusicRecommendations } from '@/hooks/queries/bilibili/recommendation'
import { useNowPlayingBar } from '@/hooks/ui/useNowPlayingBar'
import { queryClient } from '@/lib/config/queryClient'
import { mapBilibiliVideoDetailsToTrack } from '@/utils/bilibili-track'

export default function RecommendationsPage() {
	useNowPlayingBar()
	const router = useRouter()
	const { colors } = useTheme()
	const [refreshing, setRefreshing] = useState(false)

	const {
		data,
		isPending,
		isError,
		refetch,
		fetchNextPage,
		hasNextPage,
		isFetchingNextPage,
	} = useBilibiliMusicRecommendations()

	const { selected, selectMode, toggle, enterSelectMode } = useTrackSelection()

	const selection = useMemo(
		() => ({
			active: selectMode,
			selected,
			toggle,
			enter: enterSelectMode,
		}),
		[enterSelectMode, selectMode, selected, toggle],
	)

	const { playTrack } = useRemotePlaylist()
	const trackMenuItems = usePlaylistMenu(playTrack)

	const tracks = useMemo(() => {
		const recommendations = data?.pages.flat() ?? []

		const unique = new Map(
			recommendations.map((item) => [item.detail.bvid, item.detail]),
		)

		return Array.from(unique.values()).map(mapBilibiliVideoDetailsToTrack)
	}, [data])

	const refresh = async () => {
		setRefreshing(true)

		try {
			await Promise.all([
				refetch(),
				queryClient.invalidateQueries({
					queryKey: youtubeCloudKey,
					predicate: (entry) => entry.queryKey.includes('FEmusic_home'),
				}),
			])
		} finally {
			setRefreshing(false)
		}
	}

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header elevated>
				<Appbar.BackAction onPress={() => router.back()} />
				<Appbar.Content title='为你推荐' />
			</Appbar.Header>
			<Text
				variant='bodyMedium'
				style={[styles.description, { color: colors.onSurfaceVariant }]}
			>
				根据 B 站推荐流筛选音乐、MV 与 VOCALOID·UTAU 内容
			</Text>
			<TrackList
				tracks={tracks}
				playTrack={playTrack}
				trackMenuItems={trackMenuItems}
				selection={selection}
				ListEmptyComponent={
					isPending ? (
						<ActivityIndicator />
					) : (
						<Text style={styles.description}>
							{isError ? 'Bilibili 推荐加载失败' : '暂无 Bilibili 推荐'}
						</Text>
					)
				}
				ListFooterComponent={
					<View>
						{isError || hasNextPage ? (
							<Button
								loading={isFetchingNextPage}
								disabled={isFetchingNextPage}
								onPress={() => void (isError ? refetch() : fetchNextPage())}
							>
								{isError ? '重试 Bilibili 推荐' : '更多 Bilibili 推荐'}
							</Button>
						) : null}
						<YouTubeMusicContent
							mode='recommendations'
							inline
							title='YouTube Music 为你推荐'
						/>
					</View>
				}
				ListHeaderComponent={<ThemedRefreshIndicator refreshing={refreshing} />}
				refreshControl={
					<ThemedRefreshControl
						refreshing={refreshing}
						onRefresh={refresh}
					/>
				}
			/>
		</View>
	)
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	description: {
		paddingHorizontal: 16,
		paddingVertical: 12,
	},
})
