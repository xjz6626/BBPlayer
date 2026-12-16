import { parseAndMergeLyrics, parseYrc } from '@bbplayer/splash'
import {
	array,
	at,
	cleanVocaloidLyricKeyword as cleanLyricKeyword,
	parseYouTubeResponse,
	string,
	type UnifiedTrack,
} from '@bbplayer/vv-core'

import type {
	IpcArgs,
	LyricCandidate,
	LyricProvider,
	ParsedLyrics,
} from '../shared/ipc'

import { fetchText } from './http'
import type { Logger } from './logger'
import {
	decodeMusicText,
	neteaseEapi,
	neteaseWeapi,
	number,
	requestQq,
} from './musicProviders'
import type { DesktopStorage, LyricOverride } from './storage'
import type { YouTubeClient } from './youtube'

type LyricArgs<
	Method extends
		| 'searchCandidates'
		| 'selectCandidate'
		| 'saveOverride'
		| 'setOffset',
> = IpcArgs<`lyrics:${Method}`>[0]

type RawLyrics = NonNullable<LyricOverride['lyrics']>

const PROVIDERS: LyricProvider[] = ['netease', 'qqmusic', 'kugou']
const PLAIN_LYRICS = /^\s*(?:\[\d+:\d|\[\d+,\d|\{)/
const LRC_OFFSET = /(?:^|\n|\\n)\s*\[offset:([+-]?\d+)\]/i

async function requestKugou(endpoint: string, params: URLSearchParams) {
	const url = new URL(endpoint)
	url.search = params.toString()

	const data = parseYouTubeResponse(
		await fetchText(url, {
			headers: {
				'User-Agent': 'IPhone-8990-searchSong',
				'UNI-UserAgent': 'iOS11.4-Phone8990-1009-0-WiFi',
			},
		}),
	)

	if (data.status !== 1 && data.status !== 200)
		throw new Error('Kugou ' + url.pathname + ' failed')

	return data
}

async function searchProvider(
	provider: LyricProvider,
	keyword: string,
): Promise<LyricCandidate[]> {
	switch (provider) {
		case 'netease': {
			const data = await neteaseWeapi('/cloudsearch/pc', {
				s: keyword,
				type: 1,
				limit: 10,
				offset: 0,
			})

			return array(at(data, 'result', 'songs')).flatMap((song) => {
				const id = number(at(song, 'id'))

				return id
					? [
							{
								id: String(id),
								title: string(at(song, 'name')),
								artist: array(at(song, 'ar'))
									.map((artist) => string(at(artist, 'name')))
									.join(' / '),
								album: string(at(song, 'al', 'name')),
								duration: number(at(song, 'dt')) / 1000,
								provider,
							},
						]
					: []
			})
		}

		case 'qqmusic': {
			const data = await requestQq(
				new URL('https://u.y.qq.com/cgi-bin/musicu.fcg'),
				JSON.stringify({
					comm: { ct: '19', cv: '1859', uin: '0' },
					req: {
						method: 'DoSearchForQQMusicDesktop',
						module: 'music.search.SearchCgiService',
						param: {
							grp: 1,
							num_per_page: 10,
							page_num: 1,
							query: keyword,
							search_type: 0,
						},
					},
				}),
			).catch(() => null)

			let songs = array(at(data, 'req', 'data', 'body', 'song', 'list'))

			if (!songs.length) {
				const url = new URL('https://c.y.qq.com/soso/fcgi-bin/search_for_qq_cp')
				url.search = new URLSearchParams({
					format: 'json',
					p: '1',
					n: '10',
					w: keyword,
				}).toString()
				songs = array(at(await requestQq(url), 'data', 'song', 'list'))
			}

			return songs.flatMap((song) => {
				const songmid = string(at(song, 'mid')) || string(at(song, 'songmid'))

				return songmid
					? [
							{
								id: songmid,
								title: decodeMusicText(
									string(at(song, 'name')) || string(at(song, 'songname')),
								),
								artist: array(at(song, 'singer'))
									.map((artist) => decodeMusicText(string(at(artist, 'name'))))
									.join(' / '),
								album: decodeMusicText(
									string(at(song, 'album', 'name')) ||
										string(at(song, 'albumname')),
								),
								duration: number(at(song, 'interval')),
								provider,
								songmid,
							},
						]
					: []
			})
		}

		case 'kugou': {
			const data = await requestKugou(
				'http://mobilecdn.kugou.com/api/v3/search/song',
				new URLSearchParams({
					api_ver: '1',
					area_code: '1',
					correct: '1',
					pagesize: '10',
					plat: '2',
					tag: '1',
					sver: '5',
					showtype: '10',
					page: '1',
					keyword,
					version: '8990',
				}),
			)

			return array(at(data, 'data', 'info')).flatMap((song) => {
				const id = string(at(song, 'hash'))

				return id
					? [
							{
								id,
								title:
									string(at(song, 'songname')) || string(at(song, 'filename')),
								artist: string(at(song, 'singername')),
								album: string(at(song, 'album_name')),
								duration: number(at(song, 'duration')),
								provider,
							},
						]
					: []
			})
		}

		default:
			throw new TypeError('Invalid lyric provider')
	}
}

async function fetchKugouLyrics(candidate: LyricCandidate) {
	let { id, accesskey } = candidate

	if (!accesskey) {
		const data = await requestKugou(
			'https://krcs.kugou.com/search',
			new URLSearchParams({
				keyword: candidate.title,
				ver: '1',
				hash: id,
				client: 'mobi',
				man: 'yes',
			}),
		)

		const match = array(data.candidates)[0]
		id =
			string(at(match, 'id')) ||
			(number(at(match, 'id')) ? String(number(at(match, 'id'))) : '')
		accesskey = string(at(match, 'accesskey'))
	}

	if (!id || !accesskey) return ''

	const data = await requestKugou(
		'https://lyrics.kugou.com/download',
		new URLSearchParams({
			charset: 'utf8',
			accesskey,
			id,
			client: 'mobi',
			fmt: 'lrc',
			ver: '1',
		}),
	)

	return Buffer.from(string(data.content), 'base64').toString('utf8')
}

async function fetchCandidate(
	candidate: LyricCandidate,
	keywordUsed: string,
): Promise<RawLyrics> {
	const { provider: source, id } = candidate

	switch (source) {
		case 'netease': {
			if (!/^\d+$/.test(id)) throw new TypeError('Invalid NetEase song ID')

			const data = await neteaseEapi('/song/lyric/v1', {
				id: Number(id),
				lv: -1,
				tv: -1,
				rv: -1,
				kv: -1,
				yv: -1,
				os: 'ios',
				ver: 1,
			})

			const yrc = string(at(data, 'yrc', 'lyric'))

			return {
				source,
				keywordUsed,
				rawOriginal: yrc || string(at(data, 'lrc', 'lyric')),
				rawTranslated:
					(yrc && string(at(data, 'ytlrc', 'lyric'))) ||
					string(at(data, 'tlyric', 'lyric')),
				rawRomanized:
					(yrc && string(at(data, 'yromalrc', 'lyric'))) ||
					string(at(data, 'romalrc', 'lyric')),
			}
		}

		case 'qqmusic': {
			const url = new URL(
				'https://i.y.qq.com/lyric/fcgi-bin/fcg_query_lyric_new.fcg',
			)

			url.search = new URLSearchParams({
				songmid: candidate.songmid ?? id,
				g_tk: '5381',
				format: 'json',
				inCharset: 'utf8',
				outCharset: 'utf-8',
				nobase64: '1',
			}).toString()
			const data = await requestQq(url)

			return {
				source,
				keywordUsed,
				rawOriginal: decodeMusicText(string(data.lyric)),
				rawTranslated: decodeMusicText(string(data.trans)),
			}
		}

		case 'kugou':
			return {
				source,
				keywordUsed,
				rawOriginal: await fetchKugouLyrics(candidate),
			}

		default:
			throw new TypeError('Invalid lyric provider')
	}
}

const normalizeLyrics = (value: string) =>
	parseYrc(value.replace(/\\n/g, '\n')).replace(
		/\[(\d{1,3}:\d{1,2})\]/g,
		'[$1.00]',
	)

function parseLyrics(raw: RawLyrics, savedOffset?: number): ParsedLyrics {
	const lines = parseAndMergeLyrics({
		lrc: normalizeLyrics(raw.rawOriginal),
		tlyric: raw.rawTranslated ? normalizeLyrics(raw.rawTranslated) : undefined,
		romalrc: raw.rawRomanized ? normalizeLyrics(raw.rawRomanized) : undefined,
	})

	const plainText = lines.length
		? lines.map((line) => line.content).join('\n')
		: raw.rawOriginal
				.split(/\r?\n|\\n/)
				.filter(
					(line) =>
						!PLAIN_LYRICS.test(line) && !/^\s*\[[a-z]+:.*\]\s*$/i.test(line),
				)
				.join('\n')
				.trim()

	return {
		...raw,
		lines,
		offsetMs: savedOffset ?? Number(LRC_OFFSET.exec(raw.rawOriginal)?.[1] ?? 0),
		isWordByWord: lines.some((line) => line.isDynamic),
		plainText,
	}
}

function requireLyrics(raw: RawLyrics, offset?: number) {
	const parsed = parseLyrics(raw, offset)

	if (!parsed.plainText.trim()) throw new Error('No lyrics available')

	return parsed
}

function validateOffset(offset: number) {
	if (!Number.isSafeInteger(offset))
		throw new TypeError('Invalid lyrics offset')
}

export class LyricsService {
	private readonly pending = new Map<string, Promise<ParsedLyrics>>()
	private readonly cache = new Map<string, ParsedLyrics>()

	constructor(
		private readonly storage: DesktopStorage,
		private readonly youtube: YouTubeClient,
		private readonly log: Logger,
	) {}

	async getForTrack(track: UnifiedTrack): Promise<ParsedLyrics> {
		const key = track.uniqueKey
		const saved = this.storage.getLyricOverride(key)

		if (saved?.lyrics) return parseLyrics(saved.lyrics, saved.offsetMs)

		let lyrics = this.cache.get(key)

		if (!lyrics) {
			let request = this.pending.get(key)

			if (!request) {
				request = this.lookup(track).finally(() => this.pending.delete(key))
				this.pending.set(key, request)
			}

			lyrics = await request

			if (lyrics.source) {
				const oldest = this.cache.keys().next().value

				if (this.cache.size >= 100 && oldest !== undefined)
					this.cache.delete(oldest)
				this.cache.set(key, lyrics)
			}
		}

		const current = this.storage.getLyricOverride(key)

		return current?.lyrics
			? parseLyrics(current.lyrics, current.offsetMs)
			: { ...lyrics, offsetMs: current?.offsetMs ?? lyrics.offsetMs }
	}

	private async lookup(track: UnifiedTrack): Promise<ParsedLyrics> {
		const keywordUsed = cleanLyricKeyword(track.title, track.artistName)

		if (keywordUsed) {
			try {
				return await Promise.any(
					PROVIDERS.map(async (provider) => {
						const candidates = await searchProvider(provider, keywordUsed)

						const best =
							candidates
								.slice(0, 5)
								.find(
									(candidate) =>
										track.duration > 0 &&
										candidate.duration > 0 &&
										Math.abs(candidate.duration - track.duration) <= 3,
								) ?? candidates[0]

						if (!best) throw new Error('No ' + provider + ' lyric candidates')

						return requireLyrics(await fetchCandidate(best, keywordUsed))
					}),
				)
			} catch (error) {
				this.log('warn', 'lyrics_provider_search_failed', String(error))
			}
		}

		if (track.youtubeSong) {
			try {
				const rawOriginal = await this.youtube.getNativeLyrics(
					track.youtubeSong.videoId,
				)

				if (rawOriginal)
					return requireLyrics({ source: 'youtube', keywordUsed, rawOriginal })
			} catch (error) {
				this.log('warn', 'youtube_lyrics_failed', String(error))
			}
		}

		return {
			source: null,
			keywordUsed,
			rawOriginal: '',
			plainText: '',
			lines: [],
			offsetMs: 0,
			isWordByWord: false,
		}
	}

	async searchCandidates({
		keyword,
		provider = 'all',
	}: LyricArgs<'searchCandidates'>) {
		const query = keyword.trim()

		if (!query) return []

		if (provider !== 'all') return searchProvider(provider, query)

		const pages = await Promise.allSettled(
			PROVIDERS.map((item) => searchProvider(item, query)),
		)

		if (pages.every((page) => page.status === 'rejected'))
			throw new Error('All lyric searches failed')

		return pages.flatMap((page) =>
			page.status === 'fulfilled' ? page.value : [],
		)
	}

	async selectCandidate({
		uniqueKey,
		candidate,
	}: LyricArgs<'selectCandidate'>) {
		const lyrics = await fetchCandidate(candidate, candidate.title)
		const offsetMs = this.storage.getLyricOverride(uniqueKey)?.offsetMs
		const parsed = requireLyrics(lyrics, offsetMs)
		this.storage.setLyricOverride(uniqueKey, { lyrics, offsetMs })

		return parsed
	}

	saveOverride({
		uniqueKey,
		rawOriginal,
		rawTranslated,
		offsetMs,
	}: LyricArgs<'saveOverride'>) {
		const offset =
			offsetMs ?? this.storage.getLyricOverride(uniqueKey)?.offsetMs

		if (offset !== undefined) validateOffset(offset)

		const lyrics: RawLyrics = {
			rawOriginal,
			rawTranslated,
			source: 'custom',
			keywordUsed: '',
		}

		const parsed = requireLyrics(lyrics, offset)
		this.storage.setLyricOverride(uniqueKey, { lyrics, offsetMs: offset })

		return parsed
	}

	setOffset({ uniqueKey, offsetMs }: LyricArgs<'setOffset'>) {
		validateOffset(offsetMs)
		this.storage.setLyricOverride(uniqueKey, {
			...this.storage.getLyricOverride(uniqueKey),
			offsetMs,
		})
	}

	resetOverride(uniqueKey: string) {
		this.storage.setLyricOverride(uniqueKey, null)
	}
}
