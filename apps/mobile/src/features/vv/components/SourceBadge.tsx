import { StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native'
import { Text, useTheme } from 'react-native-paper'

import type { UnifiedMusicTrack } from '@/features/vv/types'

export function SourceBadge({
	source,
	style,
}: {
	source: UnifiedMusicTrack['source']
	style?: StyleProp<ViewStyle>
}) {
	const { colors } = useTheme()
	const bilibili = source === 'bilibili'

	return (
		<View
			style={[
				styles.badge,
				{
					backgroundColor: bilibili
						? colors.secondaryContainer
						: colors.tertiaryContainer,
				},
				style,
			]}
		>
			<Text
				variant='labelSmall'
				style={{
					color: bilibili
						? colors.onSecondaryContainer
						: colors.onTertiaryContainer,
				}}
			>
				{bilibili ? 'B站' : 'YTM'}
			</Text>
		</View>
	)
}

const styles = StyleSheet.create({
	badge: {
		borderRadius: 6,
		paddingHorizontal: 6,
		paddingVertical: 2,
		alignSelf: 'flex-start',
	},
})
