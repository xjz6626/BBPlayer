import { type } from 'arktype'

/** The external renderer tree is JSON; individual content renderers are decoded separately. */
export const youtubeResponseSchema = type({
	'[string]': 'object.json | string | number | boolean | null',
})

export const youtubeTextSchema = type('string')

export type YouTubeResponse = typeof youtubeResponseSchema.infer

export type YouTubeValue = YouTubeResponse[string] | undefined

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
	actions?: { action: 'ACTION_ADD_VIDEO'; addedVideoId: string }[]
}
