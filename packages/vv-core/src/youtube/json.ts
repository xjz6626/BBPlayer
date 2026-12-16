import {
	isYouTubeResponse,
	type YouTubeResponse,
	type YouTubeValue,
} from './schema.ts'

export const object = (value: YouTubeValue): YouTubeResponse =>
	isYouTubeResponse(value) ? value : {}

export const array = (value: YouTubeValue): YouTubeValue[] =>
	Array.isArray(value) ? value : []

export const string = (value: YouTubeValue): string =>
	// oxlint-disable-next-line anti-slop/no-runtime-typeof -- Decode a scalar from an external renderer tree.
	typeof value === 'string' ? value : ''

export const at = (value: YouTubeValue, ...keys: string[]): YouTubeValue =>
	keys.reduce<YouTubeValue>((node, key) => object(node)[key], value)

export const text = (value: YouTubeValue): string =>
	string(value) ||
	string(at(value, 'simpleText')) ||
	string(at(value, 'content')) ||
	array(at(value, 'runs'))
		.map((run) => string(at(run, 'text')))
		.join('')

/** Visit renderer objects in wire order without validating unrelated subtrees. */
export function* objects(value: YouTubeValue): Generator<YouTubeResponse> {
	if (Array.isArray(value)) {
		for (const child of value) yield* objects(child)
	} else if (isYouTubeResponse(value)) {
		yield value

		for (const child of Object.values(value)) yield* objects(child)
	}
}
