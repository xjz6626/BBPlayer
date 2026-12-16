const NUMERIC_ID = /^\d+$/
const YOUTUBE_ID = /^[A-Za-z0-9_-]+$/

const YOUTUBE_HOSTS = new Set([
	'youtube.com',
	'www.youtube.com',
	'm.youtube.com',
	'music.youtube.com',
	'youtu.be',
])

function playlistUrl(input: string): URL | null {
	const trimmed = input.trim()
	const start = trimmed.search(/https?:\/\//i)

	const value = (start < 0 ? trimmed : trimmed.slice(start))
		.split(/\s/, 1)[0]
		.replace(/[),.;!?，。！？）]+$/, '')

	try {
		return new URL(/^https?:\/\//i.test(value) ? value : `https://${value}`)
	} catch {
		return null
	}
}

function numericId(value: string | null | undefined): string | null {
	return value && NUMERIC_ID.test(value) ? value : null
}

export function parseExternalPlaylistInfo(
	input: string,
): { id: string; source: 'netease' | 'qq' } | null {
	const url = playlistUrl(input)

	if (url?.hostname === 'music.163.com') {
		const fragment = new URLSearchParams(url.hash.split('?')[1])

		const id =
			numericId(url.searchParams.get('id')) ?? numericId(fragment.get('id'))

		return id ? { id, source: 'netease' } : null
	}

	if (url?.hostname.endsWith('.qq.com')) {
		const id =
			numericId(url.searchParams.get('id')) ??
			numericId(url.searchParams.get('disstid')) ??
			/\/playlist\/(\d+)\/?$/.exec(url.pathname)?.[1]

		return id ? { id, source: 'qq' } : null
	}

	return null
}

function bilibiliUrl(input: string): URL | null {
	const url = playlistUrl(input)

	return url && /(?:^|\.)bilibili\.com$/.test(url.hostname) ? url : null
}

export function extractBilibiliFavoriteId(input: string): string | null {
	const url = bilibiliUrl(input)
	const type = url?.searchParams.get('ctype')

	return url && (!type || type === '11')
		? numericId(url.searchParams.get('fid'))
		: null
}

export function extractBilibiliCollectionId(input: string): string | null {
	const url = bilibiliUrl(input)

	if (!url) return null

	if (url.searchParams.get('ctype') === '21')
		return numericId(url.searchParams.get('fid'))

	if (
		url.hostname !== 'space.bilibili.com' ||
		url.searchParams.get('type') === 'series'
	)
		return null

	return /^\/\d+\/lists\/(\d+)\/?$/.exec(url.pathname)?.[1] ?? null
}

export function extractYouTubePlaylistId(input: string): string | null {
	const value = input.trim()
	const url = playlistUrl(value)

	const list =
		url && YOUTUBE_HOSTS.has(url.hostname)
			? url.searchParams.get('list')
			: /^(?:VL|PL|OLAK5uy_|RD|UU|UL|FL|LL|LM$|WL$)/.test(value)
				? value
				: null

	const id = list?.replace(/^VL/, '')

	return id && YOUTUBE_ID.test(id) ? id : null
}

export function extractYouTubePlaylistBrowseId(input: string): string | null {
	const id = extractYouTubePlaylistId(input)

	return id ? `VL${id}` : null
}
