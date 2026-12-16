import md5 from 'md5'

const MIXIN_KEY_ORDER = [
	46, 47, 18, 2, 53, 8, 23, 32, 15, 50, 10, 31, 58, 3, 45, 35, 27, 43, 5, 49,
	33, 9, 42, 19, 29, 28, 14, 39, 12, 38, 41, 13,
]

export type WbiParams = Readonly<Record<string, string | number | boolean>>

/** Sign a query with an optional Unix timestamp in seconds. */
export function encWbi(
	params: WbiParams,
	imgKey: string,
	subKey: string,
	wts = Math.round(Date.now() / 1000),
): string {
	const keys = imgKey + subKey
	const mixinKey = MIXIN_KEY_ORDER.map((index) => keys[index]).join('')
	const { w_rid: _previousSignature, ...unsignedParams } = params
	const queryParams = { ...unsignedParams, wts }

	const query = Object.entries(queryParams)
		.sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
		.map(([key, value]) => {
			const filtered = String(value).replace(/[!'()*]/g, '')

			return `${encodeURIComponent(key)}=${encodeURIComponent(filtered)}`
		})
		.join('&')

	return `${query}&w_rid=${md5(query + mixinKey)}`
}
