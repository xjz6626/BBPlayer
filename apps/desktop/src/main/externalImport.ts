import {
	array,
	at,
	cleanVocaloidLyricKeyword,
	extractBilibiliCollectionId,
	extractBilibiliFavoriteId,
	extractYouTubePlaylistBrowseId,
	parseExternalPlaylistInfo,
	string,
	toUnifiedYouTubeTrack,
	type UnifiedTrack,
} from '@bbplayer/vv-core'

import type {
	BiliCollectionType,
	BiliTrackPage,
	IpcArgs,
	PlaylistImportResult,
} from '../shared/ipc'

import { toBilibiliSearchTrack, type BilibiliClient } from './bilibili'
import type { LocalLibrary } from './library'
import {
	decodeMusicText,
	neteaseEapi,
	number,
	requestQq,
} from './musicProviders'
import { youtubeSongs, type YouTubeClient } from './youtube'

type PlaylistSource =
	| { provider: 'netease' | 'qqmusic'; id: string }
	| { provider: 'bilibili'; id: number; type: BiliCollectionType; mid?: number }
	| { provider: 'youtube'; browseId: string }

interface Song {
	title: string
	artist: string
	duration: number
}

interface PlaylistContents {
	title: string
	tracks: UnifiedTrack[]
	total: number
	unmatched: string[]
}

function resolveSource(
	input: string,
	hint: IpcArgs<'externalImport:importPlaylist'>[0]['providerHint'],
): PlaylistSource {
	const value = input.trim()
	const external = parseExternalPlaylistInfo(value)
	const favorite = extractBilibiliFavoriteId(value)
	const season = extractBilibiliCollectionId(value)

	const series =
		/(?:https?:\/\/)?space\.bilibili\.com\/(\d+)\/lists\/(\d+)\/?\?[^#\s]*\btype=series(?:&|$)/i.exec(
			value,
		)

	const browseId = extractYouTubePlaylistBrowseId(value)
	let source: PlaylistSource | undefined

	if (external)
		source = {
			provider: external.source === 'qq' ? 'qqmusic' : 'netease',
			id: external.id,
		}
	else if (series)
		source = {
			provider: 'bilibili',
			type: 'series',
			id: Number(series[2]),
			mid: Number(series[1]),
		}
	else if (favorite)
		source = { provider: 'bilibili', type: 'favorite', id: Number(favorite) }
	else if (season)
		source = { provider: 'bilibili', type: 'season', id: Number(season) }
	else if (browseId) source = { provider: 'youtube', browseId }
	else if (/^[1-9]\d*$/.test(value)) {
		if (hint === 'netease' || hint === 'qqmusic')
			source = { provider: hint, id: value }
		else if (hint === 'bilibili')
			source = { provider: hint, type: 'favorite', id: Number(value) }
	}

	if (!source || (hint && hint !== 'auto' && hint !== source.provider))
		throw new TypeError('Invalid playlist link or provider')

	return source
}

async function neteasePlaylist(id: string) {
	const response = await neteaseEapi('/v6/playlist/detail', {
		s: '0',
		id,
		n: '1000',
		t: '0',
	})

	const playlist = response.playlist
	const songs = array(at(playlist, 'tracks'))
	const indexed = new Map(songs.map((song) => [number(at(song, 'id')), song]))

	const trackIds = array(at(playlist, 'trackIds')).map((entry) =>
		number(at(entry, 'id')),
	)

	const missing = trackIds.filter((trackId) => trackId && !indexed.has(trackId))

	for (let start = 0; start < missing.length; start += 100) {
		const batch = missing.slice(start, start + 100)

		const details = await neteaseEapi('/v3/song/detail', {
			c: JSON.stringify(batch.map((songId) => ({ id: songId }))),
		})

		for (const song of array(details.songs))
			indexed.set(number(at(song, 'id')), song)
	}

	const ids = trackIds.length ? trackIds : [...indexed.keys()]
	const title = string(at(playlist, 'name'))

	if (!title) throw new Error('NetEase did not return playlist details')

	return {
		title,
		songs: ids.map((songId) => {
			const song = indexed.get(songId)

			return {
				title: string(at(song, 'name')),
				artist: array(at(song, 'ar'))
					.map((artist) => string(at(artist, 'name')))
					.join(' / '),
				duration: number(at(song, 'dt')) / 1000,
				label: 'NetEase #' + songId,
			}
		}),
	}
}

async function qqPlaylist(id: string) {
	const url = new URL('https://c.y.qq.com/v8/fcg-bin/fcg_v8_playlist_cp.fcg')
	url.search = new URLSearchParams({
		id,
		disstid: id,
		format: 'json',
		newsong: '1',
		platform: 'jqspaframe.json',
	}).toString()
	const response = await requestQq(url)
	const playlist = array(at(response, 'data', 'cdlist') ?? response.cdlist)[0]
	const title = decodeMusicText(string(at(playlist, 'dissname')))

	if (!title) throw new Error('QQ Music did not return playlist details')

	return {
		title,
		songs: array(at(playlist, 'songlist')).map((song) => ({
			title: decodeMusicText(
				string(at(song, 'name')) || string(at(song, 'songname')),
			),
			artist: array(at(song, 'singer'))
				.map((artist) => decodeMusicText(string(at(artist, 'name'))))
				.join(' / '),
			duration: number(at(song, 'interval')),
			label:
				'QQ Music #' +
				(string(at(song, 'mid')) ||
					string(at(song, 'songmid')) ||
					number(at(song, 'songid'))),
		})),
	}
}

function matchText(text: string) {
	return text
		.normalize('NFKC')
		.toLowerCase()
		.replace(/[^\p{L}\p{N}]/gu, '')
}

export class ExternalImportService {
	constructor(
		private readonly library: LocalLibrary,
		private readonly bilibili: BilibiliClient,
		private readonly youtube: YouTubeClient,
	) {}

	async importPlaylist({
		input,
		providerHint,
		playlistName,
	}: IpcArgs<'externalImport:importPlaylist'>[0]): Promise<PlaylistImportResult> {
		const source = resolveSource(input, providerHint)
		const contents = await this.getContents(source)

		const playlist = this.library.createLocalPlaylist(
			playlistName?.trim() || contents.title,
			'',
			contents.tracks,
		)

		return {
			playlist,
			total: contents.total,
			matched: contents.tracks.length,
			unmatched: contents.unmatched,
		}
	}

	private async getContents(source: PlaylistSource): Promise<PlaylistContents> {
		switch (source.provider) {
			case 'bilibili':
				return this.readBiliPlaylist(source.id, source.type, source.mid)

			case 'youtube':
				return this.readYouTubePlaylist(source.browseId)

			case 'netease':
			case 'qqmusic': {
				const { title, songs } = await (source.provider === 'netease'
					? neteasePlaylist(source.id)
					: qqPlaylist(source.id))

				const tracks: UnifiedTrack[] = []
				const unmatched: string[] = []

				for (let start = 0; start < songs.length; start += 4) {
					const results = await Promise.all(
						songs.slice(start, start + 4).map(async (song) => ({
							track: song.title ? await this.matchTrack(song) : undefined,
							label:
								[song.title, song.artist].filter(Boolean).join(' - ') ||
								song.label,
						})),
					)

					for (const { track, label } of results) {
						if (track) tracks.push(track)
						else unmatched.push(label)
					}
				}

				return { title, tracks, total: songs.length, unmatched }
			}
		}
	}

	private async matchTrack(song: Song) {
		const title = cleanVocaloidLyricKeyword(song.title, song.artist)
		const target = matchText(title)

		if (!target) return undefined

		const artist = song.artist.split(' / ')[0]
		const query = artist ? title + ' ' + artist : title
		const { videos } = await this.bilibili.searchVideos(query)
		let best: UnifiedTrack | undefined
		let bestScore = -Infinity

		for (const video of videos) {
			const track = toBilibiliSearchTrack(video)

			const candidate = matchText(
				cleanVocaloidLyricKeyword(
					decodeMusicText(track.title),
					track.artistName,
				),
			)

			const exact = candidate === target
			const close = target.length > 1 && candidate.includes(target)
			const durationDiff = Math.abs(track.duration - song.duration)

			const durationMatches =
				track.duration > 0 && song.duration > 0 && durationDiff <= 12

			const expectedArtist = matchText(artist)

			const artistMatches =
				expectedArtist &&
				matchText(track.title + ' ' + track.artistName).includes(expectedArtist)

			if (!exact && !(close && (artistMatches || durationMatches))) continue

			const score =
				Number(exact) * 10 +
				Number(Boolean(artistMatches)) * 5 +
				Number(durationMatches) * 5

			if (score > bestScore) {
				best = track
				bestScore = score
			}
		}

		return best
	}

	private async readBiliPlaylist(
		id: number,
		type: BiliCollectionType,
		mid?: number,
	) {
		const tracks: UnifiedTrack[] = []
		let page: number | null = 1
		let title = ''
		let total = 0

		while (page !== null) {
			const result: BiliTrackPage = await this.bilibili.getCollectionTracks({
				id,
				type,
				mid,
				page,
			})

			title ||= result.title
			tracks.push(...result.items)
			total = result.total ?? tracks.length
			page = result.nextPage
		}

		const unmatched = Array.from(
			{ length: Math.max(0, total - tracks.length) },
			(_, index) => 'Unavailable Bilibili item #' + (index + 1),
		)

		return { title, tracks, total: Math.max(total, tracks.length), unmatched }
	}

	private async readYouTubePlaylist(browseId: string) {
		const web =
			browseId === 'VLLM' || browseId === 'VLWL'
				? null
				: await this.youtube
						.getCollectionDetail({ browseId }, 'WEB')
						.catch(() => null)

		const usable =
			web && (web.header || web.items.length || web.continuation) ? web : null

		const client = usable ? 'WEB' : 'WEB_REMIX'

		let page = usable ?? (await this.youtube.getCollectionDetail({ browseId }))

		if (!page.header && !page.items.length && !page.continuation)
			throw new Error('YouTube playlist is unavailable')

		const title = page.header?.title ?? browseId.slice(2)
		const tracks: UnifiedTrack[] = []
		const seen = new Set<string>()
		const videos = new Set<string>()

		while (true) {
			for (const song of youtubeSongs(page.items)) {
				if (videos.has(song.videoId)) continue
				videos.add(song.videoId)
				tracks.push(toUnifiedYouTubeTrack(song))
			}

			const continuation = page.continuation

			if (!continuation) break

			if (seen.has(continuation))
				throw new Error('YouTube playlist pagination repeated')
			seen.add(continuation)
			page = await this.youtube.getCollectionDetail(
				{ browseId, continuation },
				client,
			)
		}

		return { title, tracks, total: tracks.length, unmatched: [] }
	}
}
