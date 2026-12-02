import { router } from 'expo-router'
import { ScrollView, StyleSheet, View } from 'react-native'
import { Text, TouchableRipple } from 'react-native-paper'

import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import type { YouTubeCollectionItem } from '@/features/youtube/types'

export function openYouTubeCollection(item: YouTubeCollectionItem) {
	router.push({
		pathname: '/youtube-music',
		params: {
			kind: item.kind,
			browseId: item.browseId,
			title: item.title,
			subtitle: item.subtitle,
			coverUrl: item.coverUrl ?? '',
			params: item.params,
		},
	})
}

export function YouTubeCollectionShelf({
	title,
	items,
}: {
	title: string
	items: readonly YouTubeCollectionItem[]
}) {
	if (!items.length) return null

	return (
		<View style={styles.section}>
			{!!title && (
				<Text
					variant='titleSmall'
					style={styles.title}
				>
					{title}
				</Text>
			)}
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={styles.cards}
			>
				{items.map((item) => (
					<TouchableRipple
						key={`${item.browseId}:${item.params ?? ''}`}
						style={styles.card}
						onPress={() => openYouTubeCollection(item)}
						accessibilityRole='button'
						accessibilityLabel={`打开 ${item.title}`}
					>
						<View style={styles.metadata}>
							<CoverWithPlaceHolder
								id={item.browseId}
								title={item.title}
								cover={item.coverUrl}
								size={136}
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
								{item.kind === 'artist'
									? '歌手'
									: item.kind === 'album'
										? '专辑'
										: '歌单'}{' '}
								· {item.subtitle}
							</Text>
						</View>
					</TouchableRipple>
				))}
			</ScrollView>
		</View>
	)
}

const styles = StyleSheet.create({
	section: { gap: 12, paddingVertical: 12 },
	title: { paddingHorizontal: 16 },
	cards: { paddingHorizontal: 16, gap: 12 },
	card: { width: 136, borderRadius: 16, overflow: 'hidden' },
	metadata: { gap: 8 },
})
