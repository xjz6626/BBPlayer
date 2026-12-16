export const DEFAULT_WINDOW_WIDTH = 1200
export const DEFAULT_WINDOW_HEIGHT = 800
export const MIN_WINDOW_WIDTH = 900
export const MIN_WINDOW_HEIGHT = 620

const MIN_VISIBLE_SIZE = 80

export interface WindowRect {
	x: number
	y: number
	width: number
	height: number
}

export interface MainWindowState {
	bounds?: WindowRect
	maximized: boolean
}

export interface ResolvedWindowBounds {
	width: number
	height: number
	x?: number
	y?: number
}

interface DisplayOverlap {
	area: WindowRect
	width: number
	height: number
}

function clamp(value: number, min: number, max: number) {
	return Math.min(Math.max(value, min), max)
}

function fitSize(width: number, height: number, area: WindowRect | undefined) {
	if (!area) return { width: Math.round(width), height: Math.round(height) }

	return {
		width: Math.round(
			clamp(width, Math.min(MIN_WINDOW_WIDTH, area.width), area.width),
		),
		height: Math.round(
			clamp(height, Math.min(MIN_WINDOW_HEIGHT, area.height), area.height),
		),
	}
}

function overlap(rect: WindowRect, area: WindowRect): DisplayOverlap {
	const left = Math.max(rect.x, area.x)
	const top = Math.max(rect.y, area.y)
	const right = Math.min(rect.x + rect.width, area.x + area.width)
	const bottom = Math.min(rect.y + rect.height, area.y + area.height)

	return {
		area,
		width: Math.max(0, right - left),
		height: Math.max(0, bottom - top),
	}
}

export function resolveWindowBounds(
	saved: WindowRect | undefined,
	displayWorkAreas: ReadonlyArray<WindowRect>,
): ResolvedWindowBounds {
	const primary: WindowRect | undefined = displayWorkAreas[0]

	if (
		!saved ||
		![saved.x, saved.y, saved.width, saved.height].every((value) =>
			Number.isFinite(value),
		) ||
		saved.width <= 0 ||
		saved.height <= 0
	)
		return fitSize(DEFAULT_WINDOW_WIDTH, DEFAULT_WINDOW_HEIGHT, primary)

	if (displayWorkAreas.length === 0)
		return {
			width: Math.max(MIN_WINDOW_WIDTH, Math.round(saved.width)),
			height: Math.max(MIN_WINDOW_HEIGHT, Math.round(saved.height)),
		}

	let best: DisplayOverlap | undefined

	for (const area of displayWorkAreas) {
		const visible = overlap(saved, area)

		if (!best || visible.width * visible.height > best.width * best.height)
			best = visible
	}

	if (!best || best.width < MIN_VISIBLE_SIZE || best.height < MIN_VISIBLE_SIZE)
		return fitSize(saved.width, saved.height, primary)

	const { area } = best
	const size = fitSize(saved.width, saved.height, area)

	return {
		x: Math.round(clamp(saved.x, area.x, area.x + area.width - size.width)),
		y: Math.round(clamp(saved.y, area.y, area.y + area.height - size.height)),
		width: size.width,
		height: size.height,
	}
}
