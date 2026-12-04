import { useLocalSearchParams, useRouter } from 'expo-router'
import { useState } from 'react'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Appbar, Button, Text, useTheme } from 'react-native-paper'

import { getVVDiscoverTag } from '@/features/vv/catalog'
import { UnifiedFeedList } from '@/features/vv/components/UnifiedFeedList'
import { VVFilterChip } from '@/features/vv/components/VVFilterChip'
import { YouTubeDiscoverShelves } from '@/features/vv/components/YouTubeDiscoverShelves'
import { useVVTagDiscover, type DiscoverOrder } from '@/features/vv/discover'
import type { MusicSourceFilter } from '@/features/vv/types'
import { useVVPlayback } from '@/features/vv/useVVPlayback'
import { useNowPlayingBar } from '@/hooks/ui/useNowPlayingBar'
import { MAX_WIDTH } from '@/hooks/ui/useResponsiveLayout'

const ORDERS: { value: DiscoverOrder; label: string }[] = [
	{ value: 'totalrank', label: '综合' },
	{ value: 'click', label: '热门' },
	{ value: 'pubdate', label: '最新' },
]

const SOURCES: { value: MusicSourceFilter; label: string }[] = [
	{ value: 'all', label: '全部' },
	{ value: 'bilibili', label: 'B站' },
	{ value: 'youtube', label: 'YT Music' },
]

export default function TagDiscoverPage() {
	useNowPlayingBar()
	const params = useLocalSearchParams<{ tag: string }>()
	const tag = getVVDiscoverTag(params.tag)
	const router = useRouter()
	const { colors } = useTheme()
	const [order, setOrder] = useState<DiscoverOrder>('totalrank')
	const [sourceFilter, setSourceFilter] = useState<MusicSourceFilter>('all')
	const feed = useVVTagDiscover(tag, order, sourceFilter)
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
			<Appbar.Header>
				<Appbar.BackAction onPress={() => router.back()} />
				<Appbar.Content title={tag?.name ?? '主题未找到'} />
			</Appbar.Header>
			{tag ? (
				<View style={styles.body}>
					<UnifiedFeedList
						key={`${tag.id}:${order}:${sourceFilter}`}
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
								<View
									style={[
										styles.hero,
										{
											borderColor: tag.accentColor,
											backgroundColor: colors.surfaceVariant,
										},
									]}
								>
									<Text variant='headlineMedium'>{tag.name}</Text>
									<Text variant='bodyLarge'>{tag.subtitle}</Text>
									<View style={styles.actions}>
										<Button
											icon='play'
											mode='contained'
											disabled={!feed.tracks.length || playback.isPending}
											onPress={() =>
												playback.mutate({
													kind: 'all',
													tracks: feed.tracks,
													scene: tag.scene,
												})
											}
										>
											播放全部
										</Button>
										<Button
											icon='radio-tower'
											disabled={!feed.tracks.length || playback.isPending}
											onPress={() =>
												playback.mutate({
													kind: 'theme',
													tracks: feed.tracks,
													scene: tag.scene,
												})
											}
										>
											开启该主题漫游
										</Button>
									</View>
								</View>
								<ScrollView
									horizontal
									showsHorizontalScrollIndicator={false}
									contentContainerStyle={styles.chips}
								>
									{ORDERS.map((entry) => (
										<VVFilterChip
											key={entry.value}
											selected={order === entry.value}
											onPress={() => setOrder(entry.value)}
										>
											{entry.label}
										</VVFilterChip>
									))}
								</ScrollView>
								<ScrollView
									horizontal
									showsHorizontalScrollIndicator={false}
									contentContainerStyle={styles.chips}
								>
									{SOURCES.map((entry) => (
										<VVFilterChip
											key={entry.value}
											selected={sourceFilter === entry.value}
											onPress={() => setSourceFilter(entry.value)}
										>
											{entry.label}
										</VVFilterChip>
									))}
								</ScrollView>
								{sourceFilter !== 'bilibili' &&
									feed.youtubeShelves.length > 0 && (
										<YouTubeDiscoverShelves shelves={feed.youtubeShelves} />
									)}
							</>
						}
					/>
				</View>
			) : (
				<Text style={styles.missing}>
					没有找到这个歌姬或主题，请返回发现页。
				</Text>
			)}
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
	hero: {
		marginHorizontal: 16,
		padding: 20,
		borderRadius: 20,
		borderTopWidth: 12,
		gap: 12,
	},
	actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
	chips: { paddingHorizontal: 16, gap: 8 },
	missing: { padding: 24 },
})
