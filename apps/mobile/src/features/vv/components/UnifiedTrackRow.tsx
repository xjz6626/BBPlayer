import { memo } from 'react'
import { StyleSheet, View } from 'react-native'
import { Checkbox, Text, TouchableRipple, useTheme } from 'react-native-paper'

import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import type { TrackMenuItem } from '@/features/playlist/remote/components/PlaylistItem'
import { TrackMenuButton } from '@/features/playlist/remote/components/TrackMenuButton'
import { SingerTagBadges } from '@/features/vv/components/SingerTagBadges'
import { SourceBadge } from '@/features/vv/components/SourceBadge'
import type { UnifiedMusicTrack } from '@/features/vv/types'
import { useIsCurrentTrack } from '@/hooks/player/useIsCurrentTrack'
import { LIST_ITEM_COVER_SIZE } from '@/theme/dimensions'
import { formatDurationToHHMMSS } from '@/utils/time'

const EMPTY_MENU_ITEMS: TrackMenuItem[] = []

export interface UnifiedTrackRowProps {
	item: UnifiedMusicTrack
	onPress: (item: UnifiedMusicTrack) => void
	menuItems?: TrackMenuItem[]
	onLongPress?: (item: UnifiedMusicTrack) => void
	selectMode?: boolean
	isSelected?: boolean
	onToggleSelected?: (uniqueKey: string) => void
	disabled?: boolean
}

export const UnifiedTrackRow = memo(function UnifiedTrackRow({
	item,
	onPress,
	menuItems = EMPTY_MENU_ITEMS,
	onLongPress,
	selectMode = false,
	isSelected = false,
	onToggleSelected,
	disabled = false,
}: UnifiedTrackRowProps) {
	const { colors } = useTheme()
	const current = useIsCurrentTrack(item.uniqueKey)
	const highlighted = selectMode ? isSelected : current

	return (
		<View
			style={[
				styles.row,
				{
					backgroundColor: highlighted
						? colors.secondaryContainer
						: colors.surface,
					opacity: disabled ? 0.4 : 1,
				},
			]}
		>
			<TouchableRipple
				style={styles.touchable}
				disabled={disabled}
				onPress={() =>
					selectMode ? onToggleSelected?.(item.uniqueKey) : onPress(item)
				}
				onLongPress={() => onLongPress?.(item)}
				accessibilityRole='button'
				accessibilityLabel={`${item.title}，${item.artistName}`}
				accessibilityState={{ selected: highlighted, disabled }}
			>
				<View style={styles.content}>
					{selectMode && (
						<Checkbox status={isSelected ? 'checked' : 'unchecked'} />
					)}
					<CoverWithPlaceHolder
						id={item.uniqueKey}
						title={item.title}
						cover={item.coverUrl}
						size={LIST_ITEM_COVER_SIZE}
					/>
					<View style={styles.text}>
						<Text
							variant='titleSmall'
							numberOfLines={1}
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
							{item.duration > 0
								? ` · ${formatDurationToHHMMSS(item.duration)}`
								: ''}
							{item.viewCountText ? ` · ${item.viewCountText}` : ''}
						</Text>
						<View style={styles.badges}>
							<SourceBadge source={item.source} />
							{item.source === 'youtube' && (
								<SingerTagBadges
									eager='visible'
									videoId={item.youtubeSong?.videoId}
									song={item.youtubeSong}
									title={item.title}
									artistName={item.artistName}
								/>
							)}
							{item.badges.length > 0 && (
								<Text
									variant='labelSmall'
									numberOfLines={1}
									style={styles.badgeText}
								>
									{item.badges.join(' · ')}
								</Text>
							)}
						</View>
					</View>
				</View>
			</TouchableRipple>
			{!selectMode && !disabled && menuItems.length > 0 && (
				<TrackMenuButton
					menuItems={menuItems}
					accessibilityLabel={`${item.title}的更多操作`}
				/>
			)}
		</View>
	)
})

const styles = StyleSheet.create({
	row: {
		flexDirection: 'row',
		alignItems: 'center',
		borderRadius: 12,
		overflow: 'hidden',
	},
	touchable: { flex: 1 },
	content: { flexDirection: 'row', alignItems: 'center', padding: 10, gap: 12 },
	text: { flex: 1, minWidth: 0, gap: 3 },
	badges: { flexDirection: 'row', alignItems: 'center', gap: 6 },
	badgeText: { flexShrink: 1 },
})
