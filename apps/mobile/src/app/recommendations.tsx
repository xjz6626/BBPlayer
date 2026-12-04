import { useRouter } from 'expo-router'
import { useState } from 'react'
import { StyleSheet, View } from 'react-native'
import { Appbar, Button, useTheme } from 'react-native-paper'

import { SceneFilterBar } from '@/features/vv/components/SceneFilterBar'
import { UnifiedFeedList } from '@/features/vv/components/UnifiedFeedList'
import { useVVRecommendationsInfinite } from '@/features/vv/recommendations'
import type { MusicSourceFilter, VVScene } from '@/features/vv/types'
import { useVVPlayback } from '@/features/vv/useVVPlayback'
import useAppStore from '@/hooks/stores/useAppStore'
import { useNowPlayingBar } from '@/hooks/ui/useNowPlayingBar'
import { MAX_WIDTH } from '@/hooks/ui/useResponsiveLayout'

export default function RecommendationsPage() {
	useNowPlayingBar()
	const router = useRouter()
	const { colors } = useTheme()
	const defaultScene = useAppStore((state) => state.settings.defaultVVScene)
	const [scene, setScene] = useState<VVScene>(defaultScene)
	const [sourceFilter, setSourceFilter] = useState<MusicSourceFilter>('all')
	const feed = useVVRecommendationsInfinite(scene, sourceFilter)
	const playback = useVVPlayback()
	const [manualRefreshing, setManualRefreshing] = useState(false)

	const refresh = async () => {
		setManualRefreshing(true)

		try {
			await feed.refetch()
		} finally {
			setManualRefreshing(false)
		}
	}

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header elevated>
				<Appbar.BackAction onPress={() => router.back()} />
				<Appbar.Content title='为你精选' />
			</Appbar.Header>
			<View style={styles.body}>
				<UnifiedFeedList
					key={`${scene}:${sourceFilter}`}
					tracks={feed.tracks}
					isPending={feed.isPending}
					isError={feed.isError}
					refreshing={manualRefreshing}
					refetch={() => {
						void refresh()
					}}
					hasNextPage={feed.hasNextPage}
					isFetchingNextPage={feed.isFetchingNextPage}
					fetchNextPage={() => {
						void feed.fetchNextPage()
					}}
					header={
						<>
							<SceneFilterBar
								scene={scene}
								onSceneChange={setScene}
								sourceFilter={sourceFilter}
								onSourceFilterChange={setSourceFilter}
							/>
							<View style={styles.actions}>
								<Button
									icon='play'
									mode='contained'
									disabled={!feed.tracks.length || playback.isPending}
									onPress={() =>
										playback.mutate({ kind: 'all', tracks: feed.tracks, scene })
									}
								>
									播放全部
								</Button>
								<Button
									icon='radio-tower'
									mode='outlined'
									disabled={playback.isPending}
									onPress={() =>
										playback.mutate({ kind: 'mix', tracks: feed.tracks, scene })
									}
								>
									VV 漫游
								</Button>
							</View>
						</>
					}
				/>
			</View>
		</View>
	)
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	body: {
		flex: 1,
		width: '100%',
		maxWidth: MAX_WIDTH.content,
		alignSelf: 'center',
	},
	actions: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		gap: 12,
		paddingHorizontal: 16,
	},
})
