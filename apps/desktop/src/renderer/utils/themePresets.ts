import type { DesktopSettings } from '@shared/ipc'

import type { AccentRgb } from '@/utils/coverColor'

export const THEME_MODES = [
	{ id: 'aurora-dark', label: '极光暗色' },
	{ id: 'midnight-oled', label: '深空午夜' },
	{ id: 'mist-light', label: '晨雾浅色' },
] as const satisfies readonly {
	id: DesktopSettings['themeMode']
	label: string
}[]

interface AccentPreset {
	label: string
	rgb: AccentRgb | null
}

export const ACCENT_PRESETS: Record<
	DesktopSettings['accentPreset'],
	AccentPreset
> = {
	cover: { label: '封面动态取色', rgb: null },
	miku: { label: '初音苍青', rgb: { r: 57, g: 197, b: 187 } },
	tianyi: { label: '洛天依天蓝', rgb: { r: 102, g: 204, b: 255 } },
	teto: { label: '重音绯红', rgb: { r: 224, g: 79, b: 107 } },
	stardust: { label: '星尘紫', rgb: { r: 153, g: 153, b: 255 } },
	kafu: { label: '可不蓝紫', rgb: { r: 91, g: 110, b: 245 } },
}

export const ACCENT_PRESET_IDS = [
	'cover',
	'miku',
	'tianyi',
	'teto',
	'stardust',
	'kafu',
] as const
