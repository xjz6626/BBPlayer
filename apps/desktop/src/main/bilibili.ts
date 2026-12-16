import { basename, extname } from 'node:path'

import {
	bv2av,
	encWbi,
	findDefaultBilibiliFavoriteFolder,
	isBilibiliFeedCandidate,
	isBilibiliMusicVideo,
	parseWeeklyRankComment,
	toUnifiedBilibiliTrack,
	type BilibiliFavoriteFolder,
	type BilibiliRecommendationItem,
	type BilibiliVideoDetails,
	type UnifiedTrack,
	type WbiParams,
	type WeeklyRankComment,
	type WeeklyVocalRankResult,
} from '@bbplayer/vv-core'

import type {
	BiliCollection,
	BiliPage,
	BiliSubtitleTrackInfo,
	SubtitleCue,
	BiliTrackPage,
	BiliVideoPage,
	BiliWatchLaterItem,
	BilibiliProfile,
	CommentPage,
	IpcArgs,
	UnifiedComment,
} from '../shared/ipc'

import type { DesktopAuth } from './auth'
import {
	BILIBILI_ORIGIN,
	CHROME_USER_AGENT,
	cookiesFromHeader,
	fetchText,
	isHost,
	type UpstreamStream,
} from './http'
import type { Logger } from './logger'
import type { DesktopStorage, WbiKeys } from './storage'

const API = 'https://api.bilibili.com'
const WEEKLY_TITLE = /周刊(?:虚拟歌手中文曲排行榜|中[\sVＶ]+榜)[♪#\s]*(\d*)/i
const WEEKLY_UPLOADER = 156489

const BILIBILI_HEADERS = {
	Referer: BILIBILI_ORIGIN,
	'User-Agent': CHROME_USER_AGENT,
}

interface Envelope<T> {
	code: number
	message: string
	data: T
}

class BilibiliError extends Error {
	constructor(
		readonly code: number,
		endpoint: string,
		message: string,
	) {
		super(`Bilibili ${endpoint} (${code}): ${message}`)
	}
}

interface NavData {
	isLogin: boolean
	mid: number
	uname: string
	face: string
	wbi_img?: { img_url: string; sub_url: string }
}

interface SearchVideo {
	bvid: string
	aid: number
	mid: number
	title: string
	author: string
	pic: string
	duration: string
	pubdate: number
	typeid?: string
	typename?: string
}

interface FavoriteVideo {
	bvid: string
	type: number
	title: string
	cover: string
	duration: number
	attr: number
	upper: { mid: number; name: string; face?: string }
}

interface CollectionInfo {
	id: number
	title: string
	cover: string
	media_count: number
	intro: string
	upper?: { mid: number; name: string }
	attr?: number
	type?: number
	state?: number
}

type CollectionVideo = Omit<FavoriteVideo, 'type' | 'attr'>

interface BiliReply {
	rpid: number
	rpid_str?: string
	ctime: number
	like: number
	rcount: number
	action: number
	member: { mid: string; uname: string; avatar: string }
	content: { message: string }
}

const LIBRARY_PAGE_SIZE = 20

function favoriteTrack(video: CollectionVideo) {
	return toBilibiliTrack({
		bvid: video.bvid,
		title: video.title,
		pic: video.cover,
		duration: video.duration,
		owner: { ...video.upper, face: video.upper.face ?? '' },
		cid: null,
	})
}

function isFavoriteVideo(video: FavoriteVideo) {
	return video.type === 2 && Boolean(video.bvid) && (video.attr & 1) === 0
}

function validatePage(page: number) {
	if (!Number.isSafeInteger(page) || page < 1)
		throw new RangeError('Invalid Bilibili page')
}

function commentAid(bvid: string) {
	if (!/^BV1[0-9A-Za-z]{9}$/.test(bvid))
		throw new TypeError('Invalid Bilibili video ID')

	return String(bv2av(bvid))
}

function mapReply(
	reply: BiliReply,
	owner: number | undefined,
	pinned = false,
): UnifiedComment {
	return {
		id: reply.rpid_str ?? String(reply.rpid),
		source: 'bilibili',
		author: reply.member.uname,
		avatarUrl: imageUrl(reply.member.avatar) || null,
		content: reply.content.message,
		publishedTime: new Date(reply.ctime * 1000).toISOString(),
		likeCount: String(reply.like),
		replyCount: String(reply.rcount),
		liked: reply.action === 1,
		isOwner: owner === Number(reply.member.mid),
		pinned,
	}
}

interface AudioFormat {
	baseUrl?: string
	base_url?: string
	bandwidth: number
	mimeType?: string
	mime_type?: string
}

interface PlayData {
	timelength: number
	dash?: {
		audio?: AudioFormat[] | null
		dolby?: { audio?: AudioFormat[] | null }
		flac?: { audio?: AudioFormat | null }
	}
	durl?: { url: string }[]
}

async function request<T>(url: URL, cookie: string, body?: URLSearchParams) {
	const headers = new Headers(BILIBILI_HEADERS)

	if (cookie) headers.set('Cookie', cookie)

	if (body) headers.set('Origin', BILIBILI_ORIGIN)

	const json = await fetchText(url, {
		method: body ? 'POST' : 'GET',
		headers,
		body,
	})

	// SAFETY: Each fixed Bilibili endpoint supplies its documented data shape inside this envelope.
	const result = JSON.parse(json) as Envelope<T>

	if (!Number.isInteger(result?.code))
		throw new Error(`Invalid Bilibili response for ${url.pathname}`)

	if (
		result.code !== 0 &&
		!(url.pathname === '/x/web-interface/nav' && result.code === -101)
	)
		throw new BilibiliError(result.code, url.pathname, result.message)

	return result.data
}

export async function getBilibiliNavProfile(
	cookie: string,
): Promise<BilibiliProfile | null> {
	const nav = await request<NavData>(
		new URL('/x/web-interface/nav', API),
		cookie,
	)

	if (!nav?.isLogin) return null

	if (!nav.mid || !nav.uname) throw new Error('Invalid Bilibili profile')

	return { mid: nav.mid, name: nav.uname, avatarUrl: imageUrl(nav.face) }
}

function imageUrl(url: string) {
	return url.replace(/^(?:https?:)?\/\//, 'https://')
}

export function toBilibiliTrack(video: BilibiliVideoDetails) {
	const isMultiPage = (video.pages?.length ?? 0) > 1

	return toUnifiedBilibiliTrack(
		{
			uniqueKey: isMultiPage
				? `bilibili::${video.bvid}::${video.cid}`
				: `bilibili::${video.bvid}`,
			title: video.title,
			artist: {
				name: video.owner.name,
				remoteId: String(video.owner.mid),
				avatarUrl: imageUrl(video.owner.face),
			},
			coverUrl: imageUrl(video.pic),
			duration: video.duration,
			bilibiliMetadata: {
				bvid: video.bvid,
				cid: video.cid,
				isMultiPage,
				videoIsValid: true,
			},
		},
		{
			tid: video.tid,
			tid_v2: video.tid_v2,
			tname: video.tname_v2 ?? video.tname,
		},
	)
}

export function toBilibiliSearchTrack(video: SearchVideo) {
	return toBilibiliTrack({
		bvid: video.bvid,
		title: video.title,
		pic: video.pic,
		duration: video.duration
			.split(':')
			.reduce((seconds, value) => seconds * 60 + Number(value), 0),
		owner: { mid: video.mid, name: video.author, face: '' },
		cid: null,
		tid: Number(video.typeid),
		tname: video.typename,
	})
}

function imageKey(url: string) {
	const path = new URL(url).pathname

	return basename(path, extname(path))
}

function nextSundayNoon() {
	const now = new Date()
	const next = new Date(now)
	next.setDate(now.getDate() + ((7 - now.getDay()) % 7))
	next.setHours(12, 0, 0, 0)

	if (next <= now) next.setDate(next.getDate() + 7)

	return next.getTime()
}

interface WebPlayerSubtitles {
	subtitle?: {
		subtitles?: {
			id: number
			id_str?: string
			lan: string
			lan_doc: string
			subtitle_url: string
			type?: number
			ai_type?: number
		}[]
	}
}

function biliSubtitleUrl(input: string) {
	const url = URL.parse(input.startsWith('//') ? `https:${input}` : input)

	if (
		url?.protocol !== 'https:' ||
		url.port ||
		url.username ||
		url.password ||
		!['hdslb.com', 'bilibili.com', 'biliimg.com'].some((domain) =>
			isHost(url.hostname, domain),
		)
	)
		throw new TypeError('Unsupported Bilibili subtitle URL')

	return url
}

function subtitlePriority(track: BiliSubtitleTrackInfo) {
	const language = track.language
		.toLowerCase()
		.replace(/^ai-/, '')
		.split(/[-_]/, 1)[0]

	const order = ['zh', 'ja', 'en'].indexOf(language === 'jp' ? 'ja' : language)

	return (
		(track.isAi ? 8 : 0) +
		(track.isTranslation ? 4 : 0) +
		(order === -1 ? 3 : order)
	)
}

function cueToLrc({ from, content }: SubtitleCue) {
	const milliseconds = Math.round(from * 1000)
	const minutes = String(Math.floor(milliseconds / 60_000)).padStart(2, '0')
	const seconds = String(Math.floor(milliseconds / 1000) % 60).padStart(2, '0')
	const fraction = String(milliseconds % 1000).padStart(3, '0')

	return `[${minutes}:${seconds}.${fraction}]${content.replace(/\s*\r?\n\s*/g, ' ')}`
}

export async function loadBiliSubtitleTrack(input: string) {
	const url = biliSubtitleUrl(input)
	const text = await fetchText(url, { headers: BILIBILI_HEADERS })

	// SAFETY: The subtitle JSON body and cue fields are checked before use.
	const data = JSON.parse(text) as { body?: SubtitleCue[] } | null
	const cues = data?.body

	if (
		!Array.isArray(cues) ||
		!cues.every(
			(cue) =>
				cue &&
				Number.isFinite(cue.from) &&
				cue.from >= 0 &&
				Number.isFinite(cue.to) &&
				cue.to >= cue.from &&
				Object.prototype.toString.call(cue.content) === '[object String]',
		)
	)
		throw new TypeError('Invalid Bilibili subtitle cues')

	const sorted = cues.sort((a, b) => a.from - b.from)
	const lrc = ['[by:哔哩哔哩字幕]', ...sorted.map(cueToLrc)].join('\n')

	return { cues: sorted, lrc }
}

export class BilibiliClient {
	private pendingWbi?: Promise<WbiKeys>
	private pendingWeekly?: Promise<WeeklyVocalRankResult>
	private pendingGuestCookie?: Promise<string>
	private feedIndex = 0

	constructor(
		private readonly auth: DesktopAuth,
		private readonly storage: DesktopStorage,
		private readonly log: Logger,
	) {}

	private getCookie() {
		const signedIn = this.auth.getBilibili()?.cookie ?? ''

		if (cookiesFromHeader(signedIn).has('buvid3'))
			return Promise.resolve(signedIn)

		this.pendingGuestCookie ??= request<{ b_3: string; b_4: string }>(
			new URL('/x/frontend/finger/spi', API),
			'',
		)
			.then(({ b_3, b_4 }) => `buvid3=${b_3}; buvid4=${b_4}`)
			.catch((error: Error) => {
				this.pendingGuestCookie = undefined
				this.log('warn', 'bilibili_guest_cookie_failed', error.message)

				return ''
			})

		return this.pendingGuestCookie.then((guest) =>
			[signedIn, guest].filter(Boolean).join('; '),
		)
	}

	private async get<T>(
		endpoint: string,
		params: WbiParams = {},
		signed = false,
	) {
		const url = new URL(endpoint, API)

		if (signed) {
			const keys = await this.getWbiKeys()
			url.search = encWbi(params, keys.imgKey, keys.subKey)
		} else {
			for (const [key, value] of Object.entries(params))
				url.searchParams.set(key, String(value))
		}

		return request<T>(url, await this.getCookie())
	}

	getNavProfile(cookie = this.auth.getBilibili()?.cookie ?? '') {
		return getBilibiliNavProfile(cookie)
	}

	private getWbiKeys() {
		const cached = this.storage.getCache().wbi

		if (cached && cached.expiresAt > Date.now())
			return Promise.resolve(cached.value)

		this.pendingWbi ??= this.get<NavData>('/x/web-interface/nav')
			.then((nav) => {
				const keys = nav?.wbi_img

				if (!keys?.img_url || !keys.sub_url)
					throw new Error('Bilibili did not return WBI keys')

				const value = {
					imgKey: imageKey(keys.img_url),
					subKey: imageKey(keys.sub_url),
				}

				const expires = new Date()
				expires.setHours(24, 0, 0, 0)
				this.storage.updateCache({
					wbi: { expiresAt: expires.getTime(), value },
				})

				return value
			})
			.finally(() => {
				this.pendingWbi = undefined
			})

		return this.pendingWbi
	}

	private async loadDetails(ids: readonly string[]) {
		const details = new Map<string, BilibiliVideoDetails & { aid: number }>()

		for (let index = 0; index < ids.length; index += 6) {
			const batch = ids.slice(index, index + 6)

			const results = await Promise.allSettled(
				batch.map((id) => this.getVideoDetail(id)),
			)

			for (const [offset, result] of results.entries()) {
				if (result.status === 'fulfilled')
					details.set(batch[offset], result.value)
				else this.log('warn', 'bilibili_video_detail_failed', batch[offset])
			}
		}

		return details
	}

	async getMusicRecommendations() {
		const { item } = await this.get<{ item: BilibiliRecommendationItem[] }>(
			'/x/web-interface/wbi/index/top/feed/rcmd',
			{
				feed_version: 'V2',
				fresh_idx: ++this.feedIndex,
				fresh_type: 4,
				ps: 30,
				web_location: 1430650,
			},
			true,
		)

		const ids = item.filter(isBilibiliFeedCandidate).map((video) => video.bvid)
		const details = await this.loadDetails([...new Set(ids)])

		return [...details.values()].flatMap((video) =>
			isBilibiliMusicVideo(video) ? [toBilibiliTrack(video)] : [],
		)
	}

	async searchVideos(
		keyword: string,
		page = 1,
		vocalZoneOnly = false,
		newest = false,
	) {
		const params = {
			keyword,
			search_type: 'video',
			page,
			tids: vocalZoneOnly ? 30 : '',
			order: newest ? 'pubdate' : 'totalrank',
		}

		const data = await this.get<{ result?: SearchVideo[]; numPages: number }>(
			'/x/web-interface/wbi/search/type',
			params,
			true,
		)

		return {
			videos: (data.result ?? []).flatMap((video) =>
				video.bvid && Number.isFinite(video.aid)
					? [{ ...video, title: video.title.replace(/<\/?em\b[^>]*>/gi, '') }]
					: [],
			),
			nextPage: page < data.numPages ? page + 1 : null,
		}
	}

	getVideoDetail(bvid: string) {
		return this.get<BilibiliVideoDetails & { aid: number }>(
			'/x/web-interface/view',
			{ bvid },
		)
	}

	getRelatedVideos(bvid: string) {
		return this.get<BilibiliVideoDetails[]>(
			'/x/web-interface/archive/related',
			{ bvid },
		)
	}

	async getWebPlayerSubtitles(bvid: string, cid?: number) {
		const partId = cid ?? (await this.getVideoDetail(bvid)).cid

		if (!partId) throw new Error('Bilibili video has no playable part')

		const data = await this.get<WebPlayerSubtitles>(
			'/x/player/wbi/v2',
			{ bvid, cid: partId },
			true,
		)

		const tracks: BiliSubtitleTrackInfo[] = []

		for (const subtitle of data.subtitle?.subtitles ?? []) {
			if (!subtitle.subtitle_url) continue
			const isTranslation = subtitle.ai_type === 1
			tracks.push({
				id: subtitle.id_str || String(subtitle.id),
				language: subtitle.lan,
				label: subtitle.lan_doc,
				url: biliSubtitleUrl(subtitle.subtitle_url).href,
				isAi:
					subtitle.type === 1 ||
					subtitle.lan.startsWith('ai-') ||
					isTranslation,
				isTranslation,
			})
		}

		return tracks.sort((a, b) => subtitlePriority(a) - subtitlePriority(b))
	}

	async getBiliSubtitles(track: UnifiedTrack) {
		const metadata = track.bilibiliTrack?.bilibiliMetadata

		if (track.source !== 'bilibili' || !metadata)
			return { tracks: [], activeTrackId: null, cues: [], lrc: '' }

		const tracks = await this.getWebPlayerSubtitles(
			metadata.bvid,
			metadata.cid ?? undefined,
		)

		const active = tracks[0]

		if (!active) return { tracks, activeTrackId: null, cues: [], lrc: '' }

		return {
			tracks,
			activeTrackId: active.id,
			...(await loadBiliSubtitleTrack(active.url)),
		}
	}

	async getAudioStreamUrl(bvid: string, cid?: number): Promise<UpstreamStream> {
		const partId = cid ?? (await this.getVideoDetail(bvid)).cid

		if (!partId) throw new Error('Bilibili video has no playable part')

		const params = { bvid, cid: partId, fnval: 4048, fnver: 0, fourk: 1 }
		let data = await this.get<PlayData>('/x/player/wbi/playurl', params, true)

		const formats = [
			...(data.dash?.audio ?? []),
			...(data.dash?.dolby?.audio ?? []),
		]

		if (data.dash?.flac?.audio) formats.push(data.dash.flac.audio)

		const audio = formats
			.sort((a, b) => b.bandwidth - a.bandwidth)
			.find((format) => format.baseUrl || format.base_url)

		let url = audio?.baseUrl ?? audio?.base_url ?? data.durl?.[0]?.url

		if (!url) {
			data = await this.get<PlayData>(
				'/x/player/wbi/playurl',
				{ ...params, fnval: 1, qn: 16, fourk: 0 },
				true,
			)
			url = data.durl?.[0]?.url
		}

		if (!url) throw new Error('Bilibili did not return a playable stream')

		const upstream = new URL(url, BILIBILI_ORIGIN)

		if (upstream.protocol !== 'https:' && upstream.protocol !== 'http:')
			throw new Error('Bilibili returned an unsupported stream URL')
		const deadline = Number(upstream.searchParams.get('deadline'))

		return {
			url: upstream.href,
			headers: BILIBILI_HEADERS,
			duration: data.timelength / 1000,
			mimeType: audio
				? (audio.mimeType ?? audio.mime_type ?? 'audio/mp4')
				: 'video/mp4',
			expiresAt: deadline ? deadline * 1000 : Date.now() + 10 * 60_000,
		}
	}

	getWeeklyVocalRank(refresh = false) {
		const cached = this.storage.getCache().weeklyRank

		if (!refresh && cached && cached.expiresAt > Date.now())
			return Promise.resolve(cached.value)

		this.pendingWeekly ??= this.loadWeeklyRank().finally(() => {
			this.pendingWeekly = undefined
		})

		return this.pendingWeekly
	}

	private async loadWeeklyRank() {
		const { videos } = await this.searchVideos(
			'周刊虚拟歌手中文曲排行榜',
			1,
			false,
			true,
		)

		const source = videos.find(
			(video) =>
				video.mid === WEEKLY_UPLOADER && WEEKLY_TITLE.test(video.title),
		)

		if (!source)
			throw new Error('Bilibili weekly Vocaloid ranking upload was not found')

		type RankReply = WeeklyRankComment & { member: { uname: string } }

		const comments = await this.get<{
			top?: { upper?: RankReply | null }
			top_replies?: RankReply[]
			replies?: RankReply[] | null
		}>(
			'/x/v2/reply/wbi/main',
			{ oid: source.aid, type: 1, mode: 3, next: 0, plat: 1 },
			true,
		)

		const replies = [
			...(comments.top_replies ?? []),
			...(comments.replies ?? []),
		]

		if (comments.top?.upper) replies.unshift(comments.top.upper)

		const comment = replies.find(
			({ content }) =>
				content.message.includes('【主榜】') &&
				/BV[0-9A-Za-z]+/.test(content.message),
		)

		if (!comment)
			throw new Error('Bilibili weekly ranking comment was not found')

		const sections = parseWeeklyRankComment(comment)
		const entries = sections.flatMap((section) => section.entries)

		if (!entries.length)
			throw new Error('Bilibili weekly ranking comment contained no entries')

		const details = await this.loadDetails([
			...new Set(entries.map(({ bvid }) => bvid)),
		])

		for (const entry of entries) {
			const detail = details.get(entry.bvid)

			if (detail) {
				entry.detail = detail
				entry.title = detail.title
			}
		}

		const issue = source.title.match(WEEKLY_TITLE)?.[1]

		const value: WeeklyVocalRankResult = {
			video: {
				aid: source.aid,
				bvid: source.bvid,
				title: source.title,
				cover: imageUrl(source.pic),
				pubdate: source.pubdate,
				issue: issue ? Number(issue) : undefined,
			},
			commentAuthor: comment.member.uname,
			sections,
			total: entries.length,
		}

		this.storage.updateCache({
			weeklyRank: { value, expiresAt: nextSundayNoon() },
		})

		return value
	}

	private postWithCsrf(endpoint: string, params: URLSearchParams) {
		const credentials = this.auth.getBilibili()

		if (!credentials)
			throw new Error('Sign in to Bilibili to perform this action')
		params.set('csrf', credentials.bili_jct)

		return request<null>(new URL(endpoint, API), credentials.cookie, params)
	}

	async getComments(
		bvid: string,
		sort: 'hot' | 'time',
		next: number,
		owner?: number,
	): Promise<CommentPage> {
		if (!Number.isSafeInteger(next) || next < 0)
			throw new RangeError('Invalid Bilibili comment cursor')

		const data = await this.get<{
			cursor: { next: number; is_end: boolean; all_count: number }
			replies: BiliReply[] | null
			top?: { upper?: BiliReply | null; admin?: BiliReply | null }
			upper?: { mid?: number }
		}>('/x/v2/reply/main', {
			oid: commentAid(bvid),
			type: 1,
			mode: sort === 'time' ? 2 : 3,
			next,
			plat: 1,
		})

		const items = new Map<string, UnifiedComment>()
		const uploader = data.upper?.mid ?? owner

		if (next === 0) {
			for (const reply of [data.top?.upper, data.top?.admin]) {
				if (!reply) continue
				const comment = mapReply(reply, uploader, true)
				items.set(comment.id, comment)
			}
		}

		for (const reply of data.replies ?? []) {
			const comment = mapReply(reply, uploader)

			if (!items.has(comment.id)) items.set(comment.id, comment)
		}

		const hasMore = !data.cursor.is_end && data.cursor.next !== next

		return {
			items: [...items.values()],
			nextCursor: hasMore ? data.cursor.next : null,
			hasMore,
			total: data.cursor.all_count,
		}
	}

	async getCommentReplies(
		bvid: string,
		rootId: string,
		page: number,
		owner?: number,
	): Promise<CommentPage> {
		validatePage(page)

		if (!/^[1-9]\d*$/.test(rootId))
			throw new TypeError('Invalid Bilibili root comment ID')

		const data = await this.get<{
			page: { num: number; size: number; count: number }
			replies: BiliReply[] | null
		}>('/x/v2/reply/reply', {
			oid: commentAid(bvid),
			type: 1,
			root: rootId,
			pn: page,
			ps: LIBRARY_PAGE_SIZE,
		})

		const items = (data.replies ?? []).map((item) => mapReply(item, owner))

		const hasMore =
			items.length > 0 && data.page.num * data.page.size < data.page.count

		return { items, nextCursor: hasMore ? page + 1 : null, hasMore }
	}

	async setCommentLike(bvid: string, commentId: string, liked: boolean) {
		if (!/^[1-9]\d*$/.test(commentId))
			throw new TypeError('Invalid Bilibili comment ID')

		await this.postWithCsrf(
			'/x/v2/reply/action',
			new URLSearchParams({
				oid: commentAid(bvid),
				type: '1',
				rpid: commentId,
				action: liked ? '1' : '0',
			}),
		)
	}

	async getFavoriteTracksPage(
		mediaId: number,
		page = 1,
		pageSize = LIBRARY_PAGE_SIZE,
	): Promise<BiliTrackPage> {
		validatePage(page)

		const data = await this.get<{
			medias: FavoriteVideo[] | null
			info: CollectionInfo
			has_more: boolean
		}>('/x/v3/fav/resource/list', { media_id: mediaId, pn: page, ps: pageSize })

		const items = (data.medias ?? []).flatMap((video) =>
			isFavoriteVideo(video) ? [favoriteTrack(video)] : [],
		)

		return {
			title: data.info.title,
			items,
			hasMore: data.has_more,
			nextPage: data.has_more ? page + 1 : null,
			total: data.info.media_count,
		}
	}

	async getCollections(page = 1): Promise<BiliPage<BiliCollection>> {
		validatePage(page)
		const credentials = this.auth.getBilibili()

		if (!credentials)
			throw new Error('Sign in to Bilibili to access collections')

		const data = await this.get<{
			list: CollectionInfo[] | null
			count: number
			has_more: boolean
		}>('/x/v3/fav/folder/collected/list', {
			pn: page,
			ps: LIBRARY_PAGE_SIZE,
			up_mid: credentials.profile.mid,
			platform: 'web',
		})

		return {
			items: (data.list ?? []).flatMap((item) =>
				item.state === 1
					? []
					: [
							{
								id: item.id,
								type:
									item.type === 11 || item.attr === 22 ? 'favorite' : 'season',
								mid: item.upper?.mid,
								title: item.title,
								coverUrl: imageUrl(item.cover) || null,
								description: item.intro,
								trackCount: item.media_count,
							},
						],
			),
			nextPage: data.has_more ? page + 1 : null,
			hasMore: data.has_more,
			total: data.count,
		}
	}

	async getCollectionTracks({
		id,
		type,
		mid,
		page = 1,
	}: IpcArgs<'library:getBiliCollectionTracks'>[0]): Promise<BiliTrackPage> {
		validatePage(page)

		switch (type) {
			case 11:
			case 'favorite':
				return this.getFavoriteTracksPage(id, page)

			case 21:
			case 'season': {
				const {
					info,
					medias,
					has_more: more,
				} = await this.get<{
					info: CollectionInfo
					medias: CollectionVideo[] | null
					has_more?: boolean
				}>('/x/space/fav/season/list', {
					season_id: id,
					pn: page,
					ps: LIBRARY_PAGE_SIZE,
				})

				const hasMore =
					Boolean(medias?.length) &&
					(more ?? page * LIBRARY_PAGE_SIZE < info.media_count)

				return {
					title: info.title,
					items: (medias ?? []).flatMap((video) =>
						video.bvid ? [favoriteTrack(video)] : [],
					),
					nextPage: hasMore ? page + 1 : null,
					hasMore,
					total: info.media_count,
				}
			}

			case 'series': {
				const { meta } = await this.get<{
					meta: { mid: number; name: string }
				}>('/x/series/series', { series_id: id })

				const data = await this.get<{
					page: { num: number; size: number; total: number }
					archives:
						| {
								bvid: string
								title: string
								pic: string
								duration: number
								upMid?: number
						  }[]
						| null
				}>('/x/series/archives', {
					series_id: id,
					mid: mid ?? meta.mid,
					pn: page,
					ps: LIBRARY_PAGE_SIZE,
				})

				const items = (data.archives ?? []).flatMap((archive) =>
					archive.bvid
						? [
								toBilibiliTrack({
									...archive,
									cid: null,
									owner: { mid: archive.upMid ?? meta.mid, name: '', face: '' },
								}),
							]
						: [],
				)

				const hasMore =
					items.length > 0 && data.page.num * data.page.size < data.page.total

				return {
					title: meta.name,
					items,
					nextPage: hasMore ? page + 1 : null,
					hasMore,
					total: data.page.total,
				}
			}

			default:
				throw new TypeError('Invalid Bilibili collection type')
		}
	}

	async getWatchLater(): Promise<BiliWatchLaterItem[]> {
		if (!this.auth.getBilibili())
			throw new Error('Sign in to Bilibili to access Watch Later')

		const { list } = await this.get<{
			list:
				| (BilibiliVideoDetails & {
						aid: number
						count: number
						progress: number
				  })[]
				| null
		}>('/x/v2/history/toview')

		return (list ?? []).flatMap((video) => {
			if (!video.bvid) return []

			const track = toBilibiliTrack(video)

			if (video.count > 1 && track.bilibiliTrack) {
				track.bilibiliTrack.bilibiliMetadata.isMultiPage = true

				if (video.cid) {
					track.uniqueKey += '::' + video.cid
					track.bilibiliTrack.uniqueKey = track.uniqueKey
				}
			}

			return [{ aid: video.aid, progress: video.progress, track }]
		})
	}

	async removeWatchLater(aid: number) {
		if (!Number.isSafeInteger(aid) || aid < 1)
			throw new TypeError('Invalid Bilibili video ID')

		await this.postWithCsrf(
			'/x/v2/history/toview/del',
			new URLSearchParams({ aid: String(aid) }),
		)
	}

	async getVideoPages(bvid: string): Promise<BiliVideoPage[]> {
		const [video, pages] = await Promise.all([
			this.getVideoDetail(bvid),
			this.get<
				{
					cid: number
					page: number
					part: string
					duration: number
					first_frame?: string
				}[]
			>('/x/player/pagelist', { bvid }),
		])

		return pages.map(({ cid, page, part, duration, first_frame: cover }) => ({
			cid,
			page,
			part,
			track: toBilibiliTrack({
				...video,
				cid,
				duration,
				pages,
				title: pages.length > 1 ? part || video.title : video.title,
				pic: cover || video.pic,
			}),
		}))
	}

	async getAllFavoriteFolders() {
		const credentials = this.auth.getBilibili()

		if (!credentials) throw new Error('Sign in to Bilibili to access favorites')

		const data = await this.get<{
			list: BilibiliFavoriteFolder[] | null
		} | null>('/x/v3/fav/folder/created/list-all', {
			up_mid: credentials.profile.mid,
		})

		return data?.list ?? []
	}

	async getFavoriteFolderTracks(mediaId: number, maxPages = Infinity) {
		const tracks = new Map<string, ReturnType<typeof favoriteTrack>>()

		for (let page = 1; page <= maxPages; page++) {
			const result = await this.getFavoriteTracksPage(mediaId, page, 40)

			for (const track of result.items) tracks.set(track.uniqueKey, track)

			if (!result.hasMore) break
		}

		return [...tracks.values()]
	}

	async getFavoriteFolderVideoIds(mediaId: number) {
		const videos = await this.get<{ bvid: string; type: number }[] | null>(
			'/x/v3/fav/resource/ids',
			{ media_id: mediaId },
		)

		return (videos ?? []).flatMap((video) =>
			video.type === 2 ? [video.bvid] : [],
		)
	}

	async addToDefaultFavorite(bvid: string) {
		const folder = findDefaultBilibiliFavoriteFolder(
			await this.getAllFavoriteFolders(),
		)

		if (!folder) throw new Error('Bilibili has no default favorite folder')

		if ((await this.getFavoriteFolderVideoIds(folder.id)).includes(bvid))
			return { status: 'duplicate' as const }

		return this.addVideoToFavoriteFolder(bvid, folder.id)
	}

	async addVideoToFavoriteFolder(
		bvid: string,
		folderId: number,
	): Promise<{ status: 'added' | 'duplicate' }> {
		const credentials = this.auth.getBilibili()

		if (!credentials) throw new Error('Sign in to Bilibili to add favorites')
		const { aid } = await this.getVideoDetail(bvid)

		try {
			await request<null>(
				new URL('/x/v3/fav/resource/deal', API),
				credentials.cookie,
				new URLSearchParams({
					rid: String(aid),
					type: '2',
					add_media_ids: String(folderId),
					del_media_ids: '',
					platform: 'web',
					csrf: credentials.bili_jct,
				}),
			)

			return { status: 'added' }
		} catch (error) {
			if (error instanceof BilibiliError && error.code === 11201)
				return { status: 'duplicate' }
			throw error
		}
	}
}
