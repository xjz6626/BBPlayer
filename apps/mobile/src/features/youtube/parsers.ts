import {
	youtubeResponseSchema,
	youtubeTextSchema,
	type YouTubeResponse,
	type YouTubeValue,
} from './schema'
import type { YouTubeBrowsePage, YouTubeItem, YouTubeSongItem } from './types'

const object = (value: YouTubeValue): YouTubeResponse =>
	!Array.isArray(value) && youtubeResponseSchema.allows(value) ? value : {}

const array = (value: YouTubeValue): YouTubeValue[] =>
	Array.isArray(value) ? value : []

const string = (value: YouTubeValue): string =>
	youtubeTextSchema.allows(value) ? value : ''

const at = (value: YouTubeValue, ...keys: string[]): YouTubeValue =>
	keys.reduce<YouTubeValue>((v, key) => object(v)[key], value)

const runs = (value: YouTubeValue): YouTubeValue[] => array(object(value).runs)

const text = (value: YouTubeValue): string =>
	string(object(value).simpleText) ||
	runs(value)
		.map((run) => string(object(run).text))
		.join('')

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

function find(value: YouTubeValue, key: string): YouTubeValue {
	const obj = object(value)

	if (key in obj) return obj[key]

	for (const child of Array.isArray(value) ? value : Object.values(obj)) {
		const result = find(child, key)

		if (result !== undefined) return result
	}

	return undefined
}

function cover(value: YouTubeValue): string | null {
	const images = array(find(value, 'thumbnails'))

	return (
		images
			.map((image) => string(object(image).url))
			.findLast((url) => url.startsWith('https://')) ?? null
	)
}

export function durationSeconds(value: string): number {
	if (!/^\d+(?::\d{1,2}){1,2}$/.test(value)) return 0

	return value
		.split(':')
		.reduce((seconds, part) => seconds * 60 + Number(part), 0)
}

function itemRenderer(
	value: YouTubeResponse,
	section: string,
): YouTubeItem | null {
	if (
		value.isPlayable === false ||
		value.musicItemRendererDisplayPolicy ===
			'MUSIC_ITEM_RENDERER_DISPLAY_POLICY_GREY_OUT'
	)
		return null

	const columns = array(value.flexColumns).map((column) =>
		at(column, 'musicResponsiveListItemFlexColumnRenderer', 'text'),
	)

	const titleNode = value.title ?? columns[0]
	const title = text(titleNode)

	if (!title) return null
	const endpoint = object(value.navigationEndpoint)
	const watch = object(endpoint.watchEndpoint ?? at(value, 'playlistItemData'))

	const directId =
		string(watch.videoId) ||
		string(value.videoId) ||
		string(at(value, 'playlistItemData', 'videoId'))

	const titleRunEndpoint = object(object(runs(titleNode)[0]).navigationEndpoint)

	const videoId =
		directId ||
		string(at(titleRunEndpoint, 'watchEndpoint', 'videoId')) ||
		string(find(value.overlay, 'videoId'))

	const subtitleNode =
		value.subtitle ?? columns[1] ?? value.shortBylineText ?? value.ownerText

	const subtitle = text(subtitleNode)
	const subtitleRuns = runs(subtitleNode)

	if (VIDEO_ID.test(videoId)) {
		const artistRun = subtitleRuns.find((run) =>
			string(
				at(run, 'navigationEndpoint', 'browseEndpoint', 'browseId'),
			).startsWith('UC'),
		)

		const channel = string(
			at(artistRun, 'navigationEndpoint', 'browseEndpoint', 'browseId'),
		)

		const artistName =
			string(object(artistRun).text) ||
			string(object(subtitleRuns[0]).text) ||
			text(value.ownerText) ||
			subtitle.split(' • ')[0]

		const time =
			text(
				at(
					array(value.fixedColumns)[0],
					'musicResponsiveListItemFixedColumnRenderer',
					'text',
				),
			) || text(value.lengthText)

		return {
			kind: 'song',
			videoId,
			title,
			artistName,
			artistUrl: channel ? `https://www.youtube.com/channel/${channel}` : '',
			coverUrl: cover(value.thumbnail ?? value.thumbnailRenderer),
			duration:
				durationSeconds(time) ||
				durationSeconds(
					subtitle
						.split(/[•·]/)
						.at(-1)
						?.trim() ?? '',
				) ||
				Number(value.lengthSeconds) ||
				0,
			likeStatus: string(find(value.menu, 'likeStatus')) || undefined,
			section,
		}
	}

	const browse = object(
		endpoint.browseEndpoint ?? titleRunEndpoint.browseEndpoint,
	)

	const browseId = string(browse.browseId)

	const kind = browseId.startsWith('UC')
		? 'artist'
		: browseId.startsWith('MPRE')
			? 'album'
			: browseId.startsWith('VL')
				? 'playlist'
				: null

	if (!kind) return null

	return {
		kind,
		browseId,
		title,
		subtitle,
		coverUrl: cover(value.thumbnail ?? value.thumbnailRenderer),
		section,
		params: string(browse.params) || undefined,
		owned:
			string(at(find(value.menu, 'playlistEditorEndpoint'), 'playlistId')) ===
			browseId.replace(/^VL/, ''),
	}
}

/** Parse content renderers only; menu actions, headers and carousel continuations are excluded. */
export function parseYouTubeBrowsePage(
	response: YouTubeResponse,
): YouTubeBrowsePage {
	const items: YouTubeItem[] = []
	let continuation: string | null = null

	function visit(value: YouTubeValue, section = '', allowContinuation = true) {
		if (Array.isArray(value)) {
			value.forEach((child) => visit(child, section, allowContinuation))

			return
		}

		const node = object(value)

		for (const key of [
			'musicResponsiveListItemRenderer',
			'musicTwoRowItemRenderer',
			'musicMultiRowListItemRenderer',
			'videoRenderer',
			'gridVideoRenderer',
			'playlistVideoRenderer',
		]) {
			if (key in node) {
				const item = itemRenderer(object(node[key]), section)

				if (item) items.push(item)

				return
			}
		}

		if (node.musicCarouselShelfRenderer) {
			const shelf = object(node.musicCarouselShelfRenderer)
			visit(shelf.contents, text(find(shelf.header, 'title')), false)

			return
		}

		if (node.continuationItemRenderer) {
			if (allowContinuation)
				continuation =
					string(find(node.continuationItemRenderer, 'token')) || continuation

			return
		}

		if (allowContinuation && node.continuations) {
			const token = string(find(node.continuations, 'continuation'))

			if (token) continuation = token
		}

		for (const [key, child] of Object.entries(node)) {
			if (
				[
					'menu',
					'header',
					'navigationEndpoint',
					'overlay',
					'trackingParams',
					'continuations',
					'microformat',
					'frameworkUpdates',
				].includes(key)
			)
				continue
			visit(child, section, allowContinuation)
		}
	}

	const root = object(response)
	visit(
		root.contents ??
			root.continuationContents ??
			root.onResponseReceivedActions ??
			root.onResponseReceivedEndpoints ??
			root,
	)

	return {
		items: Array.from(
			new Map(items.map((item) => [youtubeItemKey(item), item])).values(),
		),
		continuation,
	}
}

export function youtubeItemKey(item: YouTubeItem): string {
	return item.kind === 'song'
		? `song:${item.videoId}`
		: `${item.kind}:${item.browseId}`
}

export function isSubscribedMusicUpload(
	song: YouTubeSongItem,
	artists: { ids: Set<string>; names: Set<string> },
): boolean {
	const id = song.artistUrl.split('/').at(-1) ?? ''

	if (
		!artists.ids.has(id) &&
		!artists.names.has(song.artistName.trim().toLowerCase())
	)
		return false

	return !/(?:雑談|お知らせ|生配信|告知|制作過程|メイキング|behind the scenes|making of|tutorial|reaction|interview|教学|乐评|饭拍)/i.test(
		song.title,
	)
}

export function albumPlaylistId(response: YouTubeResponse): string | undefined {
	const visit = (value: YouTubeValue): string | undefined => {
		const node = object(value)
		const id = string(node.playlistId)

		if (/^(?:OLAK5uy_|PL|RDCLAK)/.test(id)) return id

		for (const child of Array.isArray(value) ? value : Object.values(node)) {
			const found = visit(child)

			if (found) return found
		}

		return undefined
	}

	return visit(response)
}
