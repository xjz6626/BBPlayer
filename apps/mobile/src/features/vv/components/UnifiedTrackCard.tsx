import { memo } from 'react'
import { StyleSheet, useWindowDimensions, View } from 'react-native'
import { Surface, Text, TouchableRipple, useTheme } from 'react-native-paper'

import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import type { TrackMenuItem } from '@/features/playlist/remote/components/PlaylistItem'
import { TrackMenuButton } from '@/features/playlist/remote/components/TrackMenuButton'
import { SingerTagBadges } from '@/features/vv/components/SingerTagBadges'
import { SourceBadge } from '@/features/vv/components/SourceBadge'
import type { UnifiedMusicTrack } from '@/features/vv/types'
import { useIsCurrentTrack } from '@/hooks/player/useIsCurrentTrack'

const EMPTY_MENU_ITEMS: TrackMenuItem[] = []

export interface UnifiedTrackCardProps {
	item: UnifiedMusicTrack
	onPress: (item: UnifiedMusicTrack) => void
	menuItems?: TrackMenuItem[]
	size?: number
}

export const UnifiedTrackCard = memo(function UnifiedTrackCard({
	item,
	onPress,
	menuItems = EMPTY_MENU_ITEMS,
	size = 160,
}: UnifiedTrackCardProps) {
	const { colors, fonts } = useTheme()
	const { fontScale } = useWindowDimensions()
	const current = useIsCurrentTrack(item.uniqueKey)

	return (
		<Surface
			elevation={0}
			style={[
				styles.card,
				{
					width: size,
					backgroundColor: current
						? colors.secondaryContainer
						: colors.surfaceVariant,
				},
			]}
		>
			<TouchableRipple
				onPress={() => onPress(item)}
				accessibilityRole='button'
				accessibilityLabel={`${item.title}，${item.artistName}`}
				accessibilityState={{ selected: current }}
			>
				<View>
					<CoverWithPlaceHolder
						id={item.uniqueKey}
						title={item.title}
						cover={item.coverUrl}
						size={size}
						borderRadius={16}
					/>
					<View style={styles.details}>
						<Text
							variant='titleSmall'
							numberOfLines={2}
							style={{
								color: current ? colors.primary : colors.onSurface,
								minHeight: fonts.titleSmall.lineHeight * fontScale * 2,
							}}
						>
							{item.title}
						</Text>
						<Text
							variant='bodySmall'
							numberOfLines={1}
							style={{ color: colors.onSurfaceVariant }}
						>
							{item.artistName}
						</Text>
						<Text
							variant='labelSmall'
							numberOfLines={1}
							style={{ minHeight: fonts.labelSmall.lineHeight * fontScale }}
						>
							{item.badges.join(' · ')}
						</Text>
					</View>
				</View>
			</TouchableRipple>
			<View style={styles.footer}>
				<View style={styles.sourceTags}>
					<SourceBadge source={item.source} />
					{item.source === 'youtube' && (
						<SingerTagBadges
							eager='visible'
							videoId={item.youtubeSong?.videoId}
							song={item.youtubeSong}
							title={item.title}
							artistName={item.artistName}
							maxTags={1}
							singleLine
						/>
					)}
				</View>
				{menuItems.length > 0 && (
					<TrackMenuButton
						menuItems={menuItems}
						accessibilityLabel={`${item.title}的更多操作`}
					/>
				)}
			</View>
		</Surface>
	)
})

const styles = StyleSheet.create({
	card: { borderRadius: 16, overflow: 'hidden' },
	sourceTags: {
		flexDirection: 'row',
		flexWrap: 'nowrap',
		alignItems: 'center',
		gap: 4,
		flex: 1,
	},
	details: { padding: 10, gap: 4 },
	footer: {
		paddingLeft: 10,
		minHeight: 40,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
})
