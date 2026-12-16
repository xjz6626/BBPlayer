export interface AccentRgb {
	r: number
	g: number
	b: number
}

export const DEFAULT_ACCENT: AccentRgb = { r: 92, g: 200, b: 255 }

interface ColorBin extends AccentRgb {
	count: number
	weight: number
}

export async function extractCoverColor(
	url: string | null,
): Promise<AccentRgb> {
	if (!url) return DEFAULT_ACCENT

	const image = new Image()
	image.crossOrigin = 'anonymous'
	image.src = url

	const size = 40
	const canvas = document.createElement('canvas')
	canvas.width = size
	canvas.height = size

	const context = canvas.getContext('2d')

	if (!context) return DEFAULT_ACCENT

	let pixels: Uint8ClampedArray

	try {
		await image.decode()

		const scale = size / Math.max(image.naturalWidth, image.naturalHeight)
		context.drawImage(
			image,
			0,
			0,
			image.naturalWidth * scale,
			image.naturalHeight * scale,
		)
		pixels = context.getImageData(0, 0, size, size).data
	} catch {
		// Unreadable or cross-origin artwork uses the default aurora color.
		return DEFAULT_ACCENT
	}

	const bins = new Map<number, ColorBin>()
	let dominant: ColorBin | undefined

	for (let index = 0; index < pixels.length; index += 4) {
		const r = pixels[index]
		const g = pixels[index + 1]
		const b = pixels[index + 2]
		const high = Math.max(r, g, b)
		const low = Math.min(r, g, b)
		const lightness = (high + low) / 510
		const chroma = (high - low) / 255

		if (
			pixels[index + 3] < 192 ||
			chroma < 0.16 ||
			lightness < 0.15 ||
			lightness > 0.88
		)
			continue

		const key = (r >> 5) * 64 + (g >> 5) * 8 + (b >> 5)
		const bin = bins.get(key) ?? { r: 0, g: 0, b: 0, count: 0, weight: 0 }
		bin.r += r
		bin.g += g
		bin.b += b
		bin.count++
		bin.weight += chroma * (1 - Math.abs(lightness - 0.55))
		bins.set(key, bin)

		if (!dominant || bin.weight > dominant.weight) dominant = bin
	}

	if (!dominant) return DEFAULT_ACCENT

	return {
		r: Math.round(dominant.r / dominant.count),
		g: Math.round(dominant.g / dominant.count),
		b: Math.round(dominant.b / dominant.count),
	}
}
