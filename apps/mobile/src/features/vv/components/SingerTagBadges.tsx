import Color from 'color'
import { StyleSheet, View } from 'react-native'
import { Text, useTheme } from 'react-native-paper'

import { useYouTubeTrackSingerTags } from '@/features/vv/youtubeTagEnrichment'
import type { YouTubeSongItem } from '@/features/youtube/types'

export function SingerTagBadges({
	videoId,
	title,
	artistName,
	eager = true,
	song,
	maxTags = 2,
	singleLine = false,
}: {
	videoId?: string
	title: string
	artistName?: string
	eager?: boolean | 'visible'
	song?: YouTubeSongItem
	maxTags?: number
	singleLine?: boolean
}) {
	const { dark } = useTheme()

	const tags = useYouTubeTrackSingerTags(
		videoId,
		title,
		artistName,
		eager,
		song,
	)

	const visibleTags = tags.slice(0, Math.max(0, maxTags))

	if (!visibleTags.length) return null

	return (
		<View style={[styles.tags, singleLine && styles.singleLine]}>
			{visibleTags.map((tag) => {
				const color = dark
					? Color(tag.color).lighten(0.5).hex()
					: Color(tag.color).darken(0.2).hex()

				return (
					<View
						key={tag.name}
						style={[
							styles.tag,
							{
								borderColor: Color(color).alpha(0.5).string(),
								backgroundColor: Color(color).alpha(0.1).string(),
							},
						]}
					>
						<Text
							variant='labelSmall'
							numberOfLines={1}
							style={{ color }}
						>
							{tag.name}
						</Text>
					</View>
				)
			})}
		</View>
	)
}

const styles = StyleSheet.create({
	tags: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, flexShrink: 1 },
	singleLine: { flexWrap: 'nowrap' },
	tag: {
		borderWidth: StyleSheet.hairlineWidth,
		borderRadius: 8,
		paddingHorizontal: 5,
		paddingVertical: 1,
		flexShrink: 1,
	},
})
