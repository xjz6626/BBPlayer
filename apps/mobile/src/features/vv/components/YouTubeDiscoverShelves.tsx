import { router } from 'expo-router'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Text, TouchableRipple } from 'react-native-paper'

import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import { UnifiedTrackCard } from '@/features/vv/components/UnifiedTrackCard'
import {
	toUnifiedYouTubeTrack,
	type UnifiedMusicTrack,
} from '@/features/vv/types'
import { useUnifiedTrackActions } from '@/features/vv/useUnifiedTrackActions'
import { useEnrichYouTubeTrackTags } from '@/features/vv/youtubeTagEnrichment'
import { formatYouTubeCollectionSubtitle } from '@/features/youtube/collectionMetadata'
import type { YouTubeItem, YouTubeShelf } from '@/features/youtube/types'

function itemKey(item: YouTubeItem) {
	return item.kind === 'song' ? item.videoId : item.browseId
}

export function mergeYouTubeShelves(
	shelves: readonly YouTubeShelf[],
): YouTubeShelf[] {
	const groups = new Map<string, YouTubeShelf>()

	for (const shelf of shelves) {
		const key = `${shelf.title}:${shelf.moreBrowseId ?? ''}`
		const previous = groups.get(key)

		const unique = new Map(
			(previous?.items ?? []).map((item) => [itemKey(item), item]),
		)

		for (const item of shelf.items) unique.set(itemKey(item), item)
		groups.set(key, { ...shelf, items: Array.from(unique.values()) })
	}

	return Array.from(groups.values())
}

export function YouTubeDiscoverShelves({
	shelves,
}: {
	shelves: readonly YouTubeShelf[]
}) {
	const actions = useUnifiedTrackActions()

	const enrichedTracks = useEnrichYouTubeTrackTags(
		shelves.flatMap((shelf) =>
			shelf.items.flatMap((item) =>
				item.kind === 'song' ? [toUnifiedYouTubeTrack(item)] : [],
			),
		),
	)

	const trackMap = new Map(
		enrichedTracks.map((track) => [track.uniqueKey, track]),
	)

	const play = (item: UnifiedMusicTrack) => {
		void actions.playNow(item).catch(() => undefined)
	}

	return (
		<View style={styles.container}>
			{mergeYouTubeShelves(shelves).map((shelf) => (
				<View
					key={`${shelf.title}:${shelf.moreBrowseId ?? ''}`}
					style={styles.section}
				>
					<Text
						variant='titleSmall'
						style={styles.heading}
					>
						{shelf.title}
					</Text>
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={styles.cards}
					>
						{shelf.items.flatMap((item) => {
							if (item.kind === 'song') {
								const track =
									trackMap.get(`youtube::${item.videoId}`) ??
									toUnifiedYouTubeTrack(item)

								if (track.score === 0) return []

								return [
									<UnifiedTrackCard
										key={itemKey(item)}
										item={track}
										onPress={play}
										menuItems={actions.buildMenuItems(track)}
										size={148}
									/>,
								]
							}

							return [
								<TouchableRipple
									key={itemKey(item)}
									style={styles.collection}
									accessibilityRole='button'
									accessibilityLabel={item.title}
									onPress={() =>
										router.push({
											pathname: '/youtube-music',
											params: {
												kind: item.kind,
												browseId: item.browseId,
												title: item.title,
												params: item.params,
											},
										})
									}
								>
									<View style={styles.collectionContent}>
										<CoverWithPlaceHolder
											id={item.browseId}
											title={item.title}
											cover={item.coverUrl}
											size={148}
											borderRadius={16}
										/>
										<Text
											variant='titleSmall'
											numberOfLines={2}
										>
											{item.title}
										</Text>
										<Text
											variant='bodySmall'
											numberOfLines={1}
										>
											{formatYouTubeCollectionSubtitle(item)}
										</Text>
									</View>
								</TouchableRipple>,
							]
						})}
					</ScrollView>
				</View>
			))}
		</View>
	)
}

const styles = StyleSheet.create({
	container: { gap: 20 },
	section: { gap: 10 },
	heading: { paddingHorizontal: 16 },
	cards: { paddingHorizontal: 16, gap: 12 },
	collection: { width: 148, borderRadius: 16, overflow: 'hidden' },
	collectionContent: { gap: 8 },
})
