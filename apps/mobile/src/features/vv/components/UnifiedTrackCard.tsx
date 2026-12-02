import { memo } from 'react'
import { StyleSheet, View } from 'react-native'
import { Surface, Text, TouchableRipple, useTheme } from 'react-native-paper'

import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import type { TrackMenuItem } from '@/features/playlist/remote/components/PlaylistItem'
import { TrackMenuButton } from '@/features/playlist/remote/components/TrackMenuButton'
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
	const { colors } = useTheme()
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
							style={{ color: current ? colors.primary : colors.onSurface }}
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
						{item.badges.length > 0 && (
							<Text
								variant='labelSmall'
								numberOfLines={1}
							>
								{item.badges.join(' · ')}
							</Text>
						)}
					</View>
				</View>
			</TouchableRipple>
			<View style={styles.footer}>
				<SourceBadge source={item.source} />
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
	details: { padding: 10, gap: 4 },
	footer: {
		paddingLeft: 10,
		minHeight: 40,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
})
