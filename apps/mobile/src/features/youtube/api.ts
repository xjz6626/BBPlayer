import { Orpheus } from '@bbplayer/orpheus'
import { Platform } from 'react-native'

import { parseYouTubePlayerTags } from '@/features/vv/singerTags'
import {
	editablePlaylistId,
	isEditableYouTubePlaylist,
} from '@/features/youtube/playlistLogic'

import {
	albumPlaylistId,
	extractYouTubeRadioAutomix,
	parseAddToPlaylistOptions,
	parseCreatedPlaylistId,
	parsePlaylistEditResult,
	parseYouTubeBrowsePage,
	parseYouTubePlaylistMembershipPage,
	parseYouTubeRadioPage,
	parseYouTubeSearchPage,
	PlaylistDedupeOptionError,
} from './parsers'
import {
	parseYouTubeResponse,
	type YouTubeRequest,
	type YouTubeResponse,
} from './schema'
import type {
	SubscribedArtistList,
	YouTubeBrowsePage,
	YouTubeCollectionItem,
	YouTubeMusicAccount,
	YouTubeSongItem,
} from './types'
import {
	extractYouTubeCommentsContinuation,
	parseYouTubeCommentsPage,
	type YouTubeCommentsPage,
} from './youtubeComments'
import {
	extractYouTubeLyricsBrowseId,
	parseYouTubeTimedLyricsToLrc,
	parseYouTubePlainLyricsToLrc,
} from './youtubeLyrics'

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

	return parseYouTubeResponse(json)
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

export async function getSubscribedArtistList(
	signal: AbortSignal,
): Promise<SubscribedArtistList> {
	const artists: YouTubeCollectionItem[] = []
	const ids = new Set<string>()
	const names = new Set<string>()
	const avatarByChannelId = new Map<string, string | null>()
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
			if (item.kind !== 'artist' || ids.has(item.browseId)) continue
			artists.push(item)
			ids.add(item.browseId)
			names.add(item.title.trim().toLowerCase())
			avatarByChannelId.set(item.browseId, item.coverUrl)
		}

		continuation = page.continuation

		if (continuation && tokens.has(continuation))
			throw new Error('关注列表分页重复，请刷新重试')

		if (continuation) tokens.add(continuation)
	} while (continuation)

	return { artists, ids, names, avatarByChannelId }
}

export async function likeYouTubeSong(
	song: YouTubeSongItem | string,
	liked: boolean,
) {
	await request(liked ? 'like/like' : 'like/removelike', {
		// oxlint-disable-next-line anti-slop/no-runtime-typeof -- Accept an ID for queue operations and a song for existing callers.
		target: { videoId: typeof song === 'string' ? song : song.videoId },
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

export async function getEditableYouTubePlaylists(
	videoId?: string,
): Promise<YouTubeCollectionItem[]> {
	try {
		const options = parseAddToPlaylistOptions(
			await request(
				'playlist/get_add_to_playlist',
				videoId ? { videoIds: [videoId] } : {},
			),
		)

		if (options.length) return options
	} catch {
		// Some WEB_REMIX accounts omit the picker; use explicit editor ownership below.
	}

	const playlists = new Map<string, YouTubeCollectionItem>()
	const tokens = new Set<string>()
	let continuation: string | null = null

	do {
		const page = await browseYouTubeMusic(
			'FEmusic_liked_playlists',
			continuation,
		)

		for (const item of page.items) {
			if (item.kind !== 'song' && isEditableYouTubePlaylist(item))
				playlists.set(item.browseId, item)
		}

		continuation = page.continuation

		if (continuation && tokens.has(continuation)) break

		if (continuation) tokens.add(continuation)
	} while (continuation)

	return [...playlists.values()]
}

export async function getYouTubePlaylistVideoIds(
	browseId: string,
): Promise<Set<string>> {
	const videoIds = new Set<string>()
	const tokens = new Set<string>()
	let continuation: string | null = null

	do {
		const page = parseYouTubePlaylistMembershipPage(
			await request('browse', continuation ? { continuation } : { browseId }),
		)

		for (const videoId of page.videoIds) videoIds.add(videoId)
		continuation = page.continuation

		if (continuation && tokens.has(continuation))
			throw new Error('YouTube Music 歌单分页重复，请刷新重试')

		if (continuation) tokens.add(continuation)
	} while (continuation)

	return videoIds
}

export async function addSongToYouTubePlaylist(
	song: YouTubeSongItem,
	playlist: YouTubeCollectionItem,
) {
	const playlistId = editablePlaylistId(playlist.browseId)

	if (!playlistId || playlist.kind !== 'playlist')
		throw new Error('此歌单为只读歌单，无法添加歌曲')

	if (playlist.owned === false && playlist.editable !== true)
		throw new Error('没有此 YouTube Music 歌单的编辑权限')

	if (!/^[A-Za-z0-9_-]{11}$/.test(song.videoId))
		throw new Error('无效的 YouTube 歌曲 ID')

	if (playlist.containsSelectedVideos === 'ALL')
		return { status: 'duplicate' as const }

	const action = {
		action: 'ACTION_ADD_VIDEO' as const,
		addedVideoId: song.videoId,
	}

	const edit = async (dedupe: boolean) =>
		parsePlaylistEditResult(
			await request('browse/edit_playlist', {
				playlistId,
				actions: [
					dedupe ? { ...action, dedupeOption: 'DEDUPE_OPTION_CHECK' } : action,
				],
			}),
		)

	try {
		try {
			return await edit(true)
		} catch (error) {
			if (
				!(error instanceof Error) ||
				!(
					error instanceof PlaylistDedupeOptionError ||
					/\b400\b|\bbad request\b|\bdedupe[_ ]?option/i.test(error.message)
				)
			)
				throw error

			return await edit(false)
		}
	} catch (error) {
		if (error instanceof Error && error.message.includes('该歌曲已在此歌单中'))
			return { status: 'duplicate' as const }
		throw error
	}
}

export interface CreateYouTubePlaylistOptions {
	title: string
	description?: string
	privacyStatus?: 'PRIVATE' | 'UNLISTED' | 'PUBLIC'
	videoIds?: string[]
}

export async function createYouTubePlaylist(
	options: CreateYouTubePlaylistOptions,
): Promise<YouTubeCollectionItem> {
	const title = options.title.trim()

	if (!title) throw new Error('请输入歌单名称')

	const body: YouTubeRequest = {
		title,
		description: options.description?.trim() ?? '',
		privacyStatus: options.privacyStatus ?? 'PRIVATE',
	}

	if (options.videoIds?.length) body.videoIds = options.videoIds

	const playlistId = parseCreatedPlaylistId(
		await request('playlist/create', body),
	)

	if (!playlistId)
		throw new Error('YouTube Music 未返回新歌单，请刷新音乐库后重试')

	return {
		kind: 'playlist',
		browseId: `VL${playlistId}`,
		title,
		subtitle: '我的歌单',
		coverUrl: null,
		owned: true,
		editable: true,
		privacyStatus: body.privacyStatus,
	}
}

export async function getYouTubeVideoTags(videoId: string) {
	if (!/^[A-Za-z0-9_-]{11}$/.test(videoId))
		throw new Error('无效的 YouTube 歌曲 ID')

	return parseYouTubePlayerTags(await request('player', { videoId }))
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

/** Backward-compatible whitelist for existing subscription callers. */
export async function getSubscribedArtists(
	signal: AbortSignal,
): Promise<{ ids: Set<string>; names: Set<string> }> {
	const { ids, names } = await getSubscribedArtistList(signal)

	return { ids, names }
}

export function getYouTubeNewReleases(
	continuation?: string | null,
): Promise<YouTubeBrowsePage> {
	return browseYouTubeMusic('FEmusic_new_releases', continuation ?? null)
}

export async function getYouTubeRadio(
	videoId: string,
	continuation?: string | null,
): Promise<YouTubeBrowsePage> {
	const audioPanel = {
		isAudioOnly: true,
		enablePersistentPlaylistPanel: true,
	}

	const response = await request('next', {
		...audioPanel,
		videoId,
		playlistId: `RDAMVM${videoId}`,
		...(continuation ? { continuation } : { params: 'wAEB' }),
	})

	let page = parseYouTubeRadioPage(response)

	if (
		!continuation &&
		!page.items.some((item) => item.kind === 'song' && item.videoId !== videoId)
	) {
		const automix = extractYouTubeRadioAutomix(response)

		if (automix)
			page = parseYouTubeRadioPage(
				await request('next', { ...audioPanel, ...automix }),
			)
	}

	return {
		...page,
		continuation: page.continuation === continuation ? null : page.continuation,
	}
}

export async function getYouTubeTrackDetails(
	videoId: string,
): Promise<YouTubeSongItem> {
	const page = parseYouTubeRadioPage(
		await request('next', { videoId, isAudioOnly: true }),
	)

	const song = page.items.find(
		(item): item is YouTubeSongItem =>
			item.kind === 'song' && item.videoId === videoId,
	)

	if (!song) throw new Error('未能获取这首 YouTube Music 曲目的信息')

	return song
}

export async function searchYouTubeMusicRich(
	query: string,
	params?: string,
	continuation?: string | null,
): Promise<YouTubeBrowsePage> {
	const body: YouTubeRequest = { query }

	if (params) body.params = params

	if (continuation) body.continuation = continuation
	const page = parseYouTubeSearchPage(await request('search', body))

	return {
		...page,
		continuation: page.continuation === continuation ? null : page.continuation,
	}
}

export async function getYouTubeMusicLyrics(
	videoId: string,
): Promise<string | null> {
	const browseId = extractYouTubeLyricsBrowseId(
		await request('lyrics/next', { videoId, isAudioOnly: true }),
	)

	if (!browseId) return null
	const response = await request('lyrics/browse', { browseId })

	return (
		parseYouTubeTimedLyricsToLrc(response) ??
		parseYouTubePlainLyricsToLrc(response) ??
		parseYouTubePlainLyricsToLrc(await request('browse', { browseId }))
	)
}

export async function getYouTubeComments(
	videoId: string,
	continuation?: string | null,
): Promise<YouTubeCommentsPage> {
	let token = continuation

	if (!token)
		token = extractYouTubeCommentsContinuation(
			await request('web/next', { videoId }),
		)

	if (!token) return { items: [], nextContinuation: null }

	return parseYouTubeCommentsPage(
		await request('web/next', { continuation: token }),
	)
}

export async function getYouTubeCommentReplies(
	continuation: string,
): Promise<YouTubeCommentsPage> {
	return parseYouTubeCommentsPage(await request('web/next', { continuation }))
}
