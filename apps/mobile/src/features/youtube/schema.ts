type YouTubeJsonValue =
	| string
	| number
	| boolean
	| null
	| YouTubeResponse
	| YouTubeJsonValue[]

/** JSON.parse establishes the JSON tree; renderers are decoded as they are visited. */
export type YouTubeResponse = { [key: string]: YouTubeJsonValue }

export type YouTubeValue = YouTubeResponse[string] | undefined

export function isYouTubeResponse(value: unknown): value is YouTubeResponse {
	// eslint-disable-next-line anti-slop/no-runtime-typeof -- Only inspect the root; recursively validating renderer subtrees blocks the JS thread.
	return typeof value === 'object' && value !== null && !Array.isArray(value)
}

export function parseYouTubeResponse(json: string): YouTubeResponse {
	const value: unknown = JSON.parse(json)

	if (!isYouTubeResponse(value))
		throw new TypeError('YouTube Music 响应必须为 JSON 对象')

	return value
}

export interface YouTubeRequest {
	browseId?: string
	continuation?: string
	params?: string
	query?: string
	videoId?: string
	isAudioOnly?: boolean
	enablePersistentPlaylistPanel?: boolean
	target?: { videoId?: string; playlistId?: string }
	channelIds?: string[]
	playlistId?: string
	title?: string
	description?: string
	privacyStatus?: 'PRIVATE' | 'UNLISTED' | 'PUBLIC'
	videoIds?: string[]
	actions?: {
		action: 'ACTION_ADD_VIDEO'
		addedVideoId: string
		dedupeOption?: 'DEDUPE_OPTION_CHECK' | 'DEDUPE_OPTION_SKIP'
	}[]
}
