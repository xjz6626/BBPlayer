import Color, { type ColorInstance } from 'color'
import type { MD3Colors } from 'react-native-paper/lib/typescript/types'

export type VVAccentPreset =
	| 'miku'
	| 'tianyi'
	| 'teto'
	| 'stardust'
	| 'kafu'
	| 'system'

export const VV_ACCENT_PRESETS: ReadonlyArray<{
	id: VVAccentPreset
	label: string
	color: string | null
}> = [
	{ id: 'miku', label: '初音青', color: '#39C5BB' },
	{ id: 'tianyi', label: '天依蓝', color: '#66CCFF' },
	{ id: 'teto', label: 'テト红', color: '#E04F6B' },
	{ id: 'stardust', label: '星尘紫', color: '#9999FF' },
	{ id: 'kafu', label: '可不靛', color: '#5B6EF5' },
	{ id: 'system', label: '跟随系统', color: null },
]

/** Choose the clearer foreground; black or white always reaches WCAG AA. */
function foreground(background: string): string {
	const color = Color(background)

	return color.contrast(Color('#FFFFFF')) >= color.contrast(Color('#000000'))
		? '#FFFFFF'
		: '#000000'
}

function contrastingAccent(
	seed: ColorInstance,
	surface: string,
	darkMode: boolean,
): string {
	const background = Color(surface)
	const preferredTarget = Color(darkMode ? '#FFFFFF' : '#000000')
	// Also support a custom base surface whose brightness differs from its mode.

	const target =
		preferredTarget.contrast(background) >= 3
			? preferredTarget
			: Color(foreground(surface))

	for (let step = 0; step <= 100; step++) {
		const candidate = seed.mix(target, step / 100).hex()

		// Check the rounded hex that will actually be rendered.
		if (Color(candidate).contrast(background) >= 3) return candidate
	}

	return target.hex()
}

export function applyVVAccentPreset(
	baseColors: MD3Colors,
	preset: VVAccentPreset,
	darkMode: boolean,
): MD3Colors {
	const seedHex = VV_ACCENT_PRESETS.find((entry) => entry.id === preset)?.color

	if (!seedHex) return baseColors
	const seed = Color(seedHex)
	const secondarySeed = seed.desaturate(0.45).rotate(-12)
	const tertiarySeed = seed.rotate(60).desaturate(0.2)
	const containerTarget = Color(darkMode ? '#000000' : '#FFFFFF')
	const containerMix = darkMode ? 0.65 : 0.8
	const primary = contrastingAccent(seed, baseColors.surface, darkMode)

	const secondary = contrastingAccent(
		secondarySeed,
		baseColors.surface,
		darkMode,
	)

	const tertiary = contrastingAccent(tertiarySeed, baseColors.surface, darkMode)
	const primaryContainer = seed.mix(containerTarget, containerMix).hex()

	const secondaryContainer = secondarySeed
		.mix(containerTarget, containerMix)
		.hex()

	const tertiaryContainer = tertiarySeed
		.mix(containerTarget, containerMix)
		.hex()

	return {
		...baseColors,
		primary,
		onPrimary: foreground(primary),
		primaryContainer,
		onPrimaryContainer: foreground(primaryContainer),
		secondary,
		onSecondary: foreground(secondary),
		secondaryContainer,
		onSecondaryContainer: foreground(secondaryContainer),
		tertiary,
		onTertiary: foreground(tertiary),
		tertiaryContainer,
		onTertiaryContainer: foreground(tertiaryContainer),
		inversePrimary: contrastingAccent(
			seed,
			baseColors.inverseSurface,
			!darkMode,
		),
	}
}
