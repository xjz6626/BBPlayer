import type { ComponentProps } from 'react'
import { Chip, useTheme } from 'react-native-paper'

/** Use paired theme roles so custom skins retain a clear selected state. */
export function VVFilterChip({
	selected = false,
	style,
	textStyle,
	...props
}: Omit<ComponentProps<typeof Chip>, 'mode'>) {
	const theme = useTheme()
	const { colors } = theme

	const foreground = selected
		? colors.onPrimaryContainer
		: colors.onSurfaceVariant

	return (
		<Chip
			{...props}
			selected={selected}
			mode={selected ? 'flat' : 'outlined'}
			showSelectedCheck
			showSelectedOverlay={false}
			selectedColor={foreground}
			theme={{ ...theme, colors: { ...colors, primary: foreground } }}
			style={[
				style,
				{
					backgroundColor: selected ? colors.primaryContainer : colors.surface,
					borderColor: selected ? 'transparent' : colors.outlineVariant,
				},
			]}
			textStyle={[textStyle, { color: foreground }]}
		/>
	)
}
