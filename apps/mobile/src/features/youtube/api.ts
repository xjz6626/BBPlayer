import { Orpheus } from '@bbplayer/orpheus'
import { Platform } from 'react-native'

import { albumPlaylistId, parseYouTubeBrowsePage } from './parsers'
import {
	youtubeResponseSchema,
	type YouTubeRequest,
	type YouTubeResponse,
} from './schema'
import type {
	YouTubeBrowsePage,
	YouTubeCollectionItem,
	YouTubeMusicAccount,
	YouTubeSongItem,
} from './types'

export { youtubeAccountKey, youtubeCloudKey } from './keys'

export async function getYouTubeAccount(): Promise<YouTubeMusicAccount | null> {
	if (Platform.OS !== 'android') return null
	const profile = await Orpheus.getYouTubeMusicAccountJson()

	// SAFETY: The native module serializes YouTubeMusicAccount or JSON null, never session credentials.
	return JSON.parse(profile) as YouTubeMusicAccount | null
}

async function request(
	endpoint: string,
	body: YouTubeRequest,
	subscriptions = false,
): Promise<YouTubeResponse> {
	const json = await Orpheus.requestYouTubeMusicJson(
		endpoint,
		JSON.stringify(body),
		subscriptions,
	)

	return youtubeResponseSchema.assert(JSON.parse(json))
}

export async function browseYouTubeMusic(
	browseId: string,
	continuation: string | null,
	params?: string,
): Promise<YouTubeBrowsePage> {
	const body: YouTubeRequest = { browseId }

	if (continuation) body.continuation = continuation

	if (params) body.params = params
	const response = await request('browse', body, browseId === 'FEsubscriptions')
	const page = parseYouTubeBrowsePage(response)

	return {
		...page,
		continuation: page.continuation === continuation ? null : page.continuation,
	}
}

export async function getSubscribedArtists(
	signal: AbortSignal,
): Promise<{ ids: Set<string>; names: Set<string> }> {
	const ids = new Set<string>()
	const names = new Set<string>()
	const tokens = new Set<string>()
	let continuation: string | null = null

	do {
		signal.throwIfAborted()

		const page = await browseYouTubeMusic(
			'FEmusic_library_corpus_artists',
			continuation,
		)

		signal.throwIfAborted()

		for (const item of page.items) {
			if (item.kind !== 'artist') continue
			ids.add(item.browseId)
			names.add(item.title.trim().toLowerCase())
		}

		continuation = page.continuation

		if (continuation && tokens.has(continuation))
			throw new Error('关注列表分页重复，请刷新重试')

		if (continuation) tokens.add(continuation)
	} while (continuation)

	return { ids, names }
}

export async function likeYouTubeSong(song: YouTubeSongItem, liked: boolean) {
	await request(liked ? 'like/like' : 'like/removelike', {
		target: { videoId: song.videoId },
	})
}

export async function subscribeYouTubeArtist(
	channelId: string,
	subscribed: boolean,
) {
	if (!/^UC[A-Za-z0-9_-]+$/.test(channelId)) throw new Error('没有找到歌手频道')
	await request(
		subscribed ? 'subscription/subscribe' : 'subscription/unsubscribe',
		{ channelIds: [channelId] },
	)
}

export async function addSongToYouTubePlaylist(
	song: YouTubeSongItem,
	playlist: YouTubeCollectionItem,
) {
	await request('browse/edit_playlist', {
		playlistId: playlist.browseId.replace(/^VL/, ''),
		actions: [{ action: 'ACTION_ADD_VIDEO', addedVideoId: song.videoId }],
	})
}

export async function saveYouTubeCollection(
	item: YouTubeCollectionItem,
	saved: boolean,
) {
	if (item.kind === 'artist')
		return subscribeYouTubeArtist(item.browseId, saved)

	let playlistId = item.browseId.startsWith('VL')
		? item.browseId.slice(2)
		: undefined

	if (!playlistId) {
		const response = await request('browse', { browseId: item.browseId })

		playlistId = albumPlaylistId(response)
	}

	if (!playlistId) throw new Error('未能获取这张专辑的收藏信息，请稍后重试')
	await request(saved ? 'like/like' : 'like/removelike', {
		target: { playlistId },
	})
}
