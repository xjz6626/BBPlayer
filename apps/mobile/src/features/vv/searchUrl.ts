import { av2bv } from '@/utils/bilibiliId'

export type SearchStrategy =
	| { type: 'BVID'; bvid: string }
	| { type: 'FAVORITE'; id: string }
	| { type: 'COLLECTION'; id: string }
	| { type: 'SERIES'; id: string }
	| { type: 'UPLOADER'; mid: string }
	| { type: 'YOUTUBE_VIDEO'; videoId: string }
	| { type: 'YOUTUBE_PLAYLIST'; browseId: string }
	| { type: 'YOUTUBE_CHANNEL'; channelId: string }
	| { type: 'SEARCH'; query: string }
	| { type: 'INVALID_URL_NO_CTYPE' }
	| { type: 'B23_RESOLVE_ERROR'; query: string; error: Error }
	| { type: 'B23_NO_BVID_ERROR'; query: string; resolvedUrl: string }
	| { type: 'AV_PARSE_ERROR'; query: string }

const BV_REGEX = /(?<![A-Za-z0-9])(bv[0-9A-Za-z]{10})(?![A-Za-z0-9])/i
const AV_REGEX = /(?<![A-Za-z0-9])av(\d+)(?![A-Za-z0-9])/i
const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

const YOUTUBE_HOSTS = new Set([
	'youtube.com',
	'www.youtube.com',
	'm.youtube.com',
	'music.youtube.com',
	'youtu.be',
])

/** Accept a pasted URL, a scheme-less URL, or the URL at the end of share text. */
export function getSearchUrl(raw: string): URL | null {
	const trimmed = raw.trim()
	const start = trimmed.search(/https?:\/\//i)

	const value = (start >= 0 ? trimmed.slice(start) : trimmed)
		.split(/\s/)[0]
		.replace(/[),.;!?，。！？）]+$/, '')

	try {
		const url = new URL(
			/^https?:\/\//i.test(value) ? value : `https://${value}`,
		)

		return url.protocol === 'https:' || url.protocol === 'http:' ? url : null
	} catch {
		return null
	}
}

function parseVideoId(text: string): SearchStrategy | null {
	const bv = BV_REGEX.exec(text)?.[1]

	if (bv) return { type: 'BVID', bvid: `BV${bv.slice(2)}` }
	const av = AV_REGEX.exec(text)?.[1]

	if (!av) return null
	const avid = Number(av)

	return Number.isSafeInteger(avid) && avid > 0
		? { type: 'BVID', bvid: av2bv(avid) }
		: { type: 'AV_PARSE_ERROR', query: text }
}

/** Pure host/path parsing, also reused after resolving a b23.tv redirect. */
export function parseUrlToStrategy(url: URL): SearchStrategy | null {
	if (YOUTUBE_HOSTS.has(url.hostname)) {
		if (url.pathname.replace(/\/$/, '') === '/playlist') {
			const list = url.searchParams.get('list')

			if (list && /^[A-Za-z0-9_-]+$/.test(list) && list !== 'VL')
				return {
					type: 'YOUTUBE_PLAYLIST',
					browseId: list.startsWith('VL') ? list : `VL${list}`,
				}
		}

		const channel = /^\/channel\/(UC[A-Za-z0-9_-]+)\/?$/.exec(url.pathname)?.[1]

		if (channel) return { type: 'YOUTUBE_CHANNEL', channelId: channel }

		const videoId =
			url.hostname === 'youtu.be'
				? /^\/([^/]+)\/?$/.exec(url.pathname)?.[1]
				: url.pathname.replace(/\/$/, '') === '/watch'
					? url.searchParams.get('v')
					: /^\/shorts\/([^/]+)\/?$/.exec(url.pathname)?.[1]

		// A watch URL with a list parameter still identifies the selected song.
		return videoId && VIDEO_ID.test(videoId)
			? { type: 'YOUTUBE_VIDEO', videoId }
			: null
	}

	const ctype = url.searchParams.get('ctype')
	const fid = url.searchParams.get('fid')

	if (fid && (!ctype || ctype === '11')) return { type: 'FAVORITE', id: fid }

	if (fid && ctype === '21') return { type: 'COLLECTION', id: fid }

	if (url.hostname === 'space.bilibili.com') {
		const [, mid, section, id] = url.pathname.split('/')

		if (mid && /^\d+$/.test(mid)) {
			if (section === 'lists' && id) {
				if (!/^\d+$/.test(id)) return null

				return url.searchParams.get('type') === 'series'
					? { type: 'SERIES', id }
					: { type: 'COLLECTION', id }
			}

			return { type: 'UPLOADER', mid }
		}
	}

	const mid = /^\/space\/(\d+)(?:\/|$)/i.exec(url.pathname)?.[1]

	if (mid) return { type: 'UPLOADER', mid }

	// Avoid lowercasing a bare BV identifier through URL.hostname.
	return parseVideoId(url.pathname + url.search + url.hash)
}

export function parseSearchInput(raw: string): SearchStrategy {
	const query = raw.trim()
	const url = getSearchUrl(query)

	return (
		(url && parseUrlToStrategy(url)) ??
		parseVideoId(query) ?? { type: 'SEARCH', query }
	)
}

/** The redirect transport is injected so all parsing paths can run without RN. */
export async function matchSearchInput(
	raw: string,
	resolveShortUrl: (url: string) => Promise<string>,
): Promise<SearchStrategy> {
	const query = raw.trim()
	const url = getSearchUrl(query)

	if (!url || !/(^|\.)b23\.tv$/i.test(url.hostname))
		return parseSearchInput(query)

	try {
		const resolvedUrl = await resolveShortUrl(url.toString())
		const strategy = parseSearchInput(resolvedUrl)

		return strategy.type === 'SEARCH'
			? { type: 'B23_NO_BVID_ERROR', query, resolvedUrl }
			: strategy
	} catch (error) {
		return {
			type: 'B23_RESOLVE_ERROR',
			query,
			error: error instanceof Error ? error : new Error('短链接解析失败'),
		}
	}
}
