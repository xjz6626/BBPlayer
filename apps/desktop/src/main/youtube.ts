import {
	array,
	at,
	durationSeconds,
	editablePlaylistId,
	extractYouTubeCommentsContinuation,
	extractYouTubeLyricsBrowseId,
	extractYouTubeRadioAutomix,
	isEditableYouTubePlaylist,
	object,
	objects,
	parseAddToPlaylistOptions,
	parseCreatedPlaylistId,
	parsePlaylistEditResult,
	parseYouTubeBrowsePage,
	parseYouTubeCommentsPage,
	parseYouTubePlainLyricsToLrc,
	parseYouTubeTimedLyricsToLrc,
	parseYouTubePlayerTags,
	parseYouTubeRadioPage,
	parseYouTubeResponse,
	parseYouTubeSearchPage,
	PlaylistDedupeOptionError,
	string,
	text,
	type YouTubeBrowsePage,
	type YouTubeItem,
	type YouTubeRequest,
	type YouTubeResponse,
	type YouTubeSongItem,
} from '@bbplayer/vv-core'
import { Constants, Innertube } from 'youtubei.js'

import type {
	IpcArgs,
	YouTubeProfile,
	YtmCollectionPage,
	YtmLibrarySection,
	YtmPlaylistItem,
} from '../shared/ipc'

import { buildSapisidHash, type DesktopAuth } from './auth'
import {
	CHROME_USER_AGENT,
	fetchText,
	YOUTUBE_MUSIC_ORIGIN,
	type UpstreamStream,
} from './http'
import type { Logger } from './logger'

type RequestCredentials = { cookie: string; sapisid: string }

type PlaylistAction =
	| { action: 'ACTION_SET_PLAYLIST_NAME'; playlistName: string }
	| { action: 'ACTION_SET_PLAYLIST_DESCRIPTION'; playlistDescription: string }
	| {
			action: 'ACTION_ADD_VIDEO'
			addedVideoId: string
			dedupeOption?: 'DEDUPE_OPTION_CHECK' | 'DEDUPE_OPTION_SKIP'
	  }
	| {
			action: 'ACTION_REMOVE_VIDEO'
			removedVideoId: string
			setVideoId: string
	  }

type RequestBody = Omit<YouTubeRequest, 'actions'> & {
	actions?: PlaylistAction[]
}

const LIBRARY_SECTIONS: Record<YtmLibrarySection, string> = {
	likes: 'VLLM',
	playlists: 'FEmusic_liked_playlists',
	albums: 'FEmusic_liked_albums',
	artists: 'FEmusic_library_corpus_artists',
}

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

const WEB_ORIGIN = 'https://www.youtube.com'
const YTM_ANDROID_VERSION = '7.29.52'

const CLIENTS = {
	WEB_REMIX: {
		origin: YOUTUBE_MUSIC_ORIGIN,
		version: Constants.CLIENTS.YTMUSIC.VERSION,
		id: '67',
		userAgent: CHROME_USER_AGENT,
	},
	WEB: {
		origin: WEB_ORIGIN,
		version: Constants.CLIENTS.WEB.VERSION,
		id: '1',
		userAgent: CHROME_USER_AGENT,
	},
	ANDROID_MUSIC: {
		origin: YOUTUBE_MUSIC_ORIGIN,
		version: YTM_ANDROID_VERSION,
		id: '21',
		userAgent:
			'com.google.android.apps.youtube.music/' +
			YTM_ANDROID_VERSION +
			' (Linux; U; Android 14)',
	},
}

const STREAM_CLIENTS = ['ANDROID_VR', 'TV', 'WEB'] as const

async function request(
	endpoint: string,
	body: RequestBody,
	credentials?: RequestCredentials,
	clientName: keyof typeof CLIENTS = 'WEB_REMIX',
) {
	const { origin, version: clientVersion, id, userAgent } = CLIENTS[clientName]
	const url = new URL(`/youtubei/v1/${endpoint}`, origin)
	url.searchParams.set('prettyPrint', 'false')

	if (
		body.continuation &&
		(clientName === 'WEB_REMIX' || endpoint === 'browse')
	) {
		url.searchParams.set('continuation', body.continuation)
		url.searchParams.set('ctoken', body.continuation)
		url.searchParams.set('type', 'next')
	}

	const headers = new Headers({
		'Content-Type': 'application/json',
		Origin: origin,
		Referer: origin + '/',
		'User-Agent': userAgent,
		'X-Origin': origin,
		'X-Youtube-Client-Name': id,
		'X-Youtube-Client-Version': clientVersion,
	})

	if (credentials) {
		headers.set('Cookie', credentials.cookie)
		headers.set('Authorization', buildSapisidHash(credentials.sapisid, origin))
		headers.set('X-Goog-AuthUser', '0')
	}

	const response = parseYouTubeResponse(
		await fetchText(url, {
			method: 'POST',
			headers,
			body: JSON.stringify({
				...body,
				context: {
					client: {
						clientName,
						clientVersion,
						hl: 'zh-CN',
						gl: 'JP',
					},
				},
			}),
		}),
	)

	const error = object(response.error)

	if (response.error && endpoint !== 'browse/edit_playlist')
		throw new Error(
			`YouTube Music ${endpoint}: ${string(error.message) || 'request failed'}`,
		)

	return response
}

function webPlaylistSongs(response: YouTubeResponse) {
	const songs: YouTubeSongItem[] = []

	for (const key of [
		'contents',
		'continuationContents',
		'onResponseReceivedActions',
		'onResponseReceivedEndpoints',
	]) {
		for (const entry of objects(response[key])) {
			const row = object(entry.lockupViewModel)
			const videoId = string(row.contentId)

			if (
				row.contentType !== 'LOCKUP_CONTENT_TYPE_VIDEO' ||
				!VIDEO_ID.test(videoId)
			)
				continue

			const metadata = at(row, 'metadata', 'lockupMetadataViewModel')
			const title = text(at(metadata, 'title'))

			if (!title) continue

			const [owner] = array(
				at(metadata, 'metadata', 'contentMetadataViewModel', 'metadataRows'),
			)

			const [artist] = array(at(owner, 'metadataParts'))
			const artistText = at(artist, 'text')

			const [command] = array(at(artistText, 'commandRuns'))

			const artistChannelId = string(
				at(command, 'onTap', 'innertubeCommand', 'browseEndpoint', 'browseId'),
			)

			const thumbnail = at(row, 'contentImage', 'thumbnailViewModel')

			const cover = array(at(thumbnail, 'image', 'sources')).at(-1)
			let duration = 0

			for (const node of objects(at(thumbnail, 'overlays'))) {
				duration = durationSeconds(
					text(at(node, 'thumbnailBadgeViewModel', 'text')),
				)

				if (duration) break
			}

			songs.push({
				kind: 'song',
				videoId,
				title,
				artistName: text(artistText),
				artistChannelId: artistChannelId || undefined,
				artistUrl: artistChannelId
					? WEB_ORIGIN + '/channel/' + artistChannelId
					: '',
				coverUrl: string(at(cover, 'url')) || null,
				duration,
			})
		}
	}

	return songs
}

function webNext(body: RequestBody) {
	return request('next', body, undefined, 'WEB')
}

export async function getYouTubeAccountProfile(
	cookie: string,
	sapisid: string,
): Promise<YouTubeProfile> {
	const response = await request(
		'account/account_menu',
		{},
		{ cookie, sapisid },
	)

	for (const node of objects(response)) {
		const header = object(node.activeAccountHeaderRenderer)
		const name = text(header.accountName).trim()

		if (!name) continue

		return {
			name,
			handle: text(header.channelHandle).trim() || null,
			avatarUrl:
				string(
					at(array(at(header.accountPhoto, 'thumbnails')).at(-1), 'url'),
				) || null,
		}
	}

	throw new Error('YouTube Music account menu did not confirm sign-in')
}

export function youtubeSongs(items: readonly YouTubeItem[]) {
	return items.flatMap((item) => (item.kind === 'song' ? [item] : []))
}

function createInnertube(cookie?: string) {
	return Innertube.create({
		cookie,
		generate_session_locally: true,
		fetch: (input, init) => {
			const signal =
				init?.signal ?? (input instanceof Request ? input.signal : undefined)

			const timeout = AbortSignal.timeout(15_000)

			return fetch(input, {
				...init,
				signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
			})
		},
	})
}

export class YouTubeClient {
	private guestInnertube?: Promise<Innertube>
	private signedInnertube?: { cookie: string; instance: Promise<Innertube> }

	constructor(
		private readonly auth: DesktopAuth,
		private readonly log: Logger,
	) {}

	private request(endpoint: string, body: RequestBody) {
		return request(endpoint, body, this.auth.getYouTube())
	}

	private requireAccount() {
		const credentials = this.auth.getYouTube()

		if (!credentials)
			throw new Error('Sign in to YouTube Music to access your library')

		return credentials
	}

	getAccountProfile() {
		const { cookie, sapisid } = this.requireAccount()

		return getYouTubeAccountProfile(cookie, sapisid)
	}

	async getCollectionDetail(
		{
			browseId,
			params,
			continuation,
		}: IpcArgs<'library:getYtmCollectionDetail'>[0],
		client: 'WEB_REMIX' | 'WEB' = 'WEB_REMIX',
	): Promise<YtmCollectionPage> {
		if (!/^[A-Za-z0-9_-]+$/.test(browseId))
			throw new TypeError('Invalid YouTube browse ID')

		const body = continuation ? { continuation } : { browseId, params }

		const response =
			client === 'WEB'
				? await request('browse', body, undefined, client)
				: await this.request('browse', body)

		const page = parseYouTubeBrowsePage(response)

		if (client === 'WEB') {
			page.items.push(...webPlaylistSongs(response))

			const title =
				text(at(response, 'metadata', 'playlistMetadataRenderer', 'title')) ||
				text(at(response, 'header', 'playlistHeaderRenderer', 'title'))

			if (title && !page.header)
				page.header = { title, subtitle: '', coverUrl: null }
		}

		const playlistItems = new Map<string, YtmPlaylistItem>()

		for (const node of objects(response)) {
			const item = object(
				node.musicResponsiveListItemRenderer ?? node.playlistVideoRenderer,
			)

			const playlistData = object(item.playlistItemData)
			const videoId = string(playlistData.videoId) || string(item.videoId)

			if (!VIDEO_ID.test(videoId)) continue

			let setVideoId =
				string(playlistData.playlistSetVideoId) || string(item.setVideoId)

			if (!setVideoId) {
				for (const action of objects(item.menu)) {
					if (action.action !== 'ACTION_REMOVE_VIDEO') continue
					setVideoId = string(action.setVideoId)

					if (setVideoId) break
				}
			}

			if (setVideoId) playlistItems.set(setVideoId, { videoId, setVideoId })
		}

		return {
			...page,
			browseId,
			continuation:
				page.continuation === continuation ? null : page.continuation,
			playlistItems: [...playlistItems.values()],
		}
	}

	getLibrarySection(section: YtmLibrarySection) {
		this.requireAccount()

		if (!Object.hasOwn(LIBRARY_SECTIONS, section))
			throw new TypeError('Invalid YouTube library section')

		return this.getCollectionDetail({ browseId: LIBRARY_SECTIONS[section] })
	}

	private browse(browseId: string, continuation?: string) {
		return this.getCollectionDetail({ browseId, continuation })
	}

	async getNativeLyrics(videoId: string) {
		if (!VIDEO_ID.test(videoId)) throw new TypeError('Invalid YouTube video ID')

		const browseId = extractYouTubeLyricsBrowseId(
			await request(
				'next',
				{ videoId, isAudioOnly: true },
				undefined,
				'ANDROID_MUSIC',
			),
		)

		if (!browseId) return null

		const response = await request(
			'browse',
			{ browseId },
			undefined,
			'ANDROID_MUSIC',
		)

		return (
			parseYouTubeTimedLyricsToLrc(response) ??
			parseYouTubePlainLyricsToLrc(response) ??
			parseYouTubePlainLyricsToLrc(await this.request('browse', { browseId }))
		)
	}

	async getComments(
		videoId: string,
		continuation?: string | null,
		sort = 'hot',
	) {
		if (!VIDEO_ID.test(videoId)) throw new TypeError('Invalid YouTube video ID')

		const token =
			continuation ??
			extractYouTubeCommentsContinuation(await webNext({ videoId }))

		if (!token) return { items: [], nextContinuation: null }

		const response = await webNext({ continuation: token })

		if (!continuation && sort === 'time') {
			for (const node of objects(response)) {
				const menu = array(
					at(node, 'sortFilterSubMenuRenderer', 'subMenuItems'),
				)

				const latest = menu.find((item) =>
					/newest|recent|最新/i.test(text(at(item, 'title'))),
				)

				const sorted = string(
					at(latest, 'serviceEndpoint', 'continuationCommand', 'token'),
				)

				if (sorted && sorted !== token)
					return parseYouTubeCommentsPage(
						await webNext({ continuation: sorted }),
					)
			}
		}

		const page = parseYouTubeCommentsPage(response)

		return {
			...page,
			nextContinuation:
				page.nextContinuation === token ? null : page.nextContinuation,
		}
	}

	private async browseItems(browseId: string, maxPages = Infinity) {
		const items: YouTubeItem[] = []
		const seen = new Set<string>()
		let continuation: string | undefined

		for (let page = 1; page <= maxPages; page++) {
			const response = await this.browse(browseId, continuation)
			items.push(...response.items)

			if (!response.continuation || seen.has(response.continuation)) break
			continuation = response.continuation
			seen.add(continuation)
		}

		return items
	}

	async getHomeAndReleases() {
		const pages = await Promise.allSettled([
			this.browse('FEmusic_home'),
			this.browse('FEmusic_new_releases'),
		])

		const available: YouTubeBrowsePage[] = []

		for (const page of pages) {
			if (page.status === 'fulfilled') available.push(page.value)
			else this.log('warn', 'youtube_discover_page_failed', String(page.reason))
		}

		if (!available.length)
			throw new Error('YouTube Music home and releases failed')

		return {
			items: available.flatMap((page) => page.items),
			shelves: available.flatMap((page) => page.shelves),
		}
	}

	async searchRich(keyword: string, continuation?: string | null) {
		const response = await this.request(
			'search',
			continuation ? { continuation } : { query: keyword },
		)

		const page = parseYouTubeSearchPage(response)

		return {
			...page,
			continuation:
				page.continuation === continuation ? null : page.continuation,
		}
	}

	async getRadioTracks(videoId: string) {
		const audioPanel = {
			isAudioOnly: true,
			enablePersistentPlaylistPanel: true,
		}

		const response = await this.request('next', {
			...audioPanel,
			videoId,
			playlistId: `RDAMVM${videoId}`,
			params: 'wAEB',
		})

		const page = parseYouTubeRadioPage(response)

		const songs = youtubeSongs(page.items).filter(
			(song) => song.videoId !== videoId,
		)

		if (songs.length) return songs

		const automix = extractYouTubeRadioAutomix(response)

		if (!automix) return songs

		const mixed = parseYouTubeRadioPage(
			await this.request('next', { ...audioPanel, ...automix }),
		)

		return youtubeSongs(mixed.items).filter((song) => song.videoId !== videoId)
	}

	async getPlayerTags(videoId: string) {
		return parseYouTubePlayerTags(await this.request('player', { videoId }))
	}

	async getLibrarySeedTracks() {
		this.requireAccount()

		const [likes, collections] = await Promise.allSettled([
			this.browseItems('VLLM', 3),
			this.browseItems('FEmusic_liked_playlists'),
		])

		const songs = new Map<string, YouTubeSongItem>()

		if (likes.status === 'fulfilled') {
			for (const song of youtubeSongs(likes.value))
				songs.set(song.videoId, song)
		} else {
			this.log('warn', 'youtube_likes_failed', String(likes.reason))
		}

		if (collections.status === 'rejected') {
			if (likes.status === 'rejected')
				throw new Error('YouTube Music library and likes failed')

			this.log(
				'warn',
				'youtube_library_playlists_failed',
				String(collections.reason),
			)

			return [...songs.values()]
		}

		const ids = new Set(
			collections.value.flatMap((item) =>
				item.kind === 'playlist' && item.browseId !== 'VLLM'
					? [item.browseId]
					: [],
			),
		)

		const playlists = [...ids]

		for (let index = 0; index < playlists.length; index += 4) {
			const pages = await Promise.allSettled(
				playlists.slice(index, index + 4).map((id) => this.browseItems(id, 2)),
			)

			for (const page of pages) {
				if (page.status === 'fulfilled') {
					for (const song of youtubeSongs(page.value))
						songs.set(song.videoId, song)
				} else {
					this.log(
						'warn',
						'youtube_library_playlist_failed',
						String(page.reason),
					)
				}
			}
		}

		return [...songs.values()]
	}

	async getEditablePlaylists() {
		this.requireAccount()

		const picker = await this.request('playlist/get_add_to_playlist', {}).catch(
			(error: Error) => {
				this.log('warn', 'youtube_playlist_picker_failed', error.message)

				return null
			},
		)

		const playlists = picker ? parseAddToPlaylistOptions(picker) : []

		if (playlists.length) return playlists

		return (await this.browseItems('FEmusic_liked_playlists')).flatMap(
			(item) =>
				item.kind !== 'song' && isEditableYouTubePlaylist(item) ? [item] : [],
		)
	}

	createPrivatePlaylist(title: string) {
		return this.createPlaylist({ title })
	}

	async createPlaylist({
		title,
		description,
		privacy = 'PRIVATE',
		videoIds,
	}: IpcArgs<'library:createYtmPlaylist'>[0]) {
		this.requireAccount()
		const name = title.trim()

		if (
			!name ||
			!['PRIVATE', 'UNLISTED', 'PUBLIC'].includes(privacy) ||
			videoIds?.some((id) => !VIDEO_ID.test(id))
		)
			throw new TypeError('Invalid YouTube playlist details')

		const playlistId = parseCreatedPlaylistId(
			await this.request('playlist/create', {
				title: name,
				description: description?.trim(),
				privacyStatus: privacy,
				videoIds,
			}),
		)

		if (!playlistId)
			throw new Error('YouTube Music did not return a created playlist ID')

		return {
			kind: 'playlist' as const,
			browseId: 'VL' + playlistId,
			title: name,
			subtitle: '',
			coverUrl: null,
			owned: true as const,
			editable: true,
			privacyStatus: privacy,
		}
	}

	async editPlaylist({
		playlistId: id,
		title,
		description,
		addVideoIds,
		removeItems,
	}: IpcArgs<'library:editYtmPlaylist'>[0]) {
		this.requireAccount()
		const playlistId = editablePlaylistId(id)

		if (!playlistId) throw new TypeError('Invalid YouTube playlist ID')

		const actions: PlaylistAction[] = []

		if (title !== undefined) {
			const playlistName = title.trim()

			if (!playlistName) throw new TypeError('Playlist name is required')
			actions.push({ action: 'ACTION_SET_PLAYLIST_NAME', playlistName })
		}

		if (description !== undefined)
			actions.push({
				action: 'ACTION_SET_PLAYLIST_DESCRIPTION',
				playlistDescription: description.trim(),
			})

		for (const { videoId, setVideoId } of removeItems ?? []) {
			if (!VIDEO_ID.test(videoId) || !setVideoId)
				throw new TypeError('Invalid YouTube playlist item')
			actions.push({
				action: 'ACTION_REMOVE_VIDEO',
				removedVideoId: videoId,
				setVideoId,
			})
		}

		for (const addedVideoId of new Set(addVideoIds)) {
			if (!VIDEO_ID.test(addedVideoId))
				throw new TypeError('Invalid YouTube video ID')
			actions.push({ action: 'ACTION_ADD_VIDEO', addedVideoId })
		}

		if (actions.length)
			parsePlaylistEditResult(
				await this.request('browse/edit_playlist', { playlistId, actions }),
			)
	}

	async addVideoToPlaylist(browseId: string, videoId: string) {
		this.requireAccount()
		const playlistId = editablePlaylistId(browseId)

		if (!playlistId || !/^[A-Za-z0-9_-]{11}$/.test(videoId))
			throw new Error('Invalid YouTube playlist or video ID')

		const edit = async (dedupe: boolean) =>
			parsePlaylistEditResult(
				await this.request('browse/edit_playlist', {
					playlistId,
					actions: [
						dedupe
							? {
									action: 'ACTION_ADD_VIDEO',
									addedVideoId: videoId,
									dedupeOption: 'DEDUPE_OPTION_CHECK',
								}
							: { action: 'ACTION_ADD_VIDEO', addedVideoId: videoId },
					],
				}),
			)

		try {
			return await edit(true)
		} catch (error) {
			if (!(error instanceof Error)) throw error

			if (error.message.includes('该歌曲已在此歌单中'))
				return { status: 'duplicate' as const }

			if (
				!(error instanceof PlaylistDedupeOptionError) &&
				!error.message.endsWith('HTTP 400')
			)
				throw error

			const existing = await this.browseItems(`VL${playlistId}`)

			if (
				existing.some(
					(item) => item.kind === 'song' && item.videoId === videoId,
				)
			)
				return { status: 'duplicate' as const }

			return edit(false)
		}
	}

	async likeVideo(videoId: string) {
		this.requireAccount()
		await this.request('like/like', { target: { videoId } })
	}

	private getInnertube(client: (typeof STREAM_CLIENTS)[number]) {
		const cookie = client === 'WEB' ? this.auth.getYouTube()?.cookie : undefined

		if (cookie) {
			if (cookie !== this.signedInnertube?.cookie) {
				const instance = createInnertube(cookie).catch((error: Error) => {
					if (this.signedInnertube?.cookie === cookie)
						this.signedInnertube = undefined
					throw error
				})

				this.signedInnertube = { cookie, instance }
			}

			return this.signedInnertube.instance
		}

		this.guestInnertube ??= createInnertube().catch((error: Error) => {
			this.guestInnertube = undefined
			throw error
		})

		return this.guestInnertube
	}

	clearSignedInnertube() {
		this.signedInnertube = undefined
	}

	async getAudioStreamUrl(videoId: string): Promise<UpstreamStream> {
		if (!/^[A-Za-z0-9_-]{11}$/.test(videoId))
			throw new Error('Invalid YouTube video ID')

		for (const client of STREAM_CLIENTS) {
			try {
				const tube = await this.getInnertube(client)
				const info = await tube.getBasicInfo(videoId, { client })

				const format = info.streaming_data?.adaptive_formats
					.filter(
						(candidate) =>
							candidate.has_audio &&
							!candidate.has_video &&
							!candidate.is_type_otf &&
							!candidate.drm_families?.length &&
							(candidate.is_original || !candidate.language),
					)
					.sort((a, b) => b.bitrate - a.bitrate)[0]

				if (!format) throw new Error('YouTube client returned no audio format')
				const url = new URL(await format.decipher(tube.session.player))

				if (url.protocol !== 'https:')
					throw new Error('YouTube returned a non-HTTPS stream')

				if (info.cpn) url.searchParams.set('cpn', info.cpn)

				const expires = Number(url.searchParams.get('expire'))

				const userAgent =
					client === 'WEB'
						? CHROME_USER_AGENT
						: Constants.CLIENTS[client].USER_AGENT

				const headers = {
					'User-Agent': userAgent,
					Origin: YOUTUBE_MUSIC_ORIGIN,
					Referer: `${YOUTUBE_MUSIC_ORIGIN}/`,
				}

				const probe = await fetch(url, {
					headers: { ...headers, Range: 'bytes=0-0' },
					signal: AbortSignal.timeout(8_000),
				})

				await probe.body?.cancel()

				if (!probe.ok) throw new Error(`YouTube audio HTTP ${probe.status}`)

				return {
					url: url.href,
					headers,
					duration:
						info.basic_info.duration ?? format.approx_duration_ms / 1000,
					mimeType: format.mime_type,
					expiresAt: expires
						? expires * 1000
						: (info.streaming_data?.expires.getTime() ??
							Date.now() + 10 * 60_000),
				}
			} catch (error) {
				this.log(
					'warn',
					'youtube_stream_client_failed',
					`${client}: ${error instanceof Error ? error.name : 'unknown error'}`,
				)
			}
		}

		throw new Error('YouTube did not return a playable audio stream')
	}
}
