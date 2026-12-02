import {
	youtubeResponseSchema,
	youtubeTextSchema,
	type YouTubeResponse,
	type YouTubeValue,
} from './schema'
import type {
	YouTubeBrowsePage,
	YouTubeChip,
	YouTubeItem,
	YouTubeMediaKind,
	YouTubeShelf,
	YouTubeSongItem,
} from './types'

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
	string(value) ||
	string(object(value).simpleText) ||
	runs(value)
		.map((run) => string(object(run).text))
		.join('')

const VIDEO_ID = /^[A-Za-z0-9_-]{11}$/

const NOISE =
	/(?:雑談|杂谈|直播|直播回放|生配信|お知らせ|告知|制作過程|メイキング|behind the scenes|making of|live stream|livestream|配信アーカイブ|tutorial|reaction|interview|教学|教程|乐评|饭拍|开箱|unboxing)/i

function find(value: YouTubeValue, key: string): YouTubeValue {
	const obj = object(value)

	if (key in obj) return obj[key]

	for (const child of Array.isArray(value) ? value : Object.values(obj)) {
		const result = find(child, key)

		if (result !== undefined) return result
	}

	return undefined
}

/** Prefer the largest secure image, including the newer avatar view-model format. */
function cover(value: YouTubeValue): string | null {
	const images = array(find(value, 'thumbnails') ?? find(value, 'sources'))
	let best: string | null = null
	let width = -1

	for (const image of images) {
		const node = object(image)
		const url = string(node.url)
		const size = Number(node.width) || 0

		if (url.startsWith('https://') && size >= width) {
			best = url
			width = size
		}
	}

	return best
}

export function durationSeconds(value: string): number {
	if (!/^\d+(?::\d{1,2}){1,2}$/.test(value)) return 0

	return value
		.split(':')
		.reduce((seconds, part) => seconds * 60 + Number(part), 0)
}

/** Relative dates are estimates: a month is 30 days and a year is 365 days. */
export function parseRelativeTimeToMs(
	relativeText: string,
	now: number = Date.now(),
): number | undefined {
	const match =
		/(\d+(?:\.\d+)?)\s*(秒钟?|seconds?|secs?|分钟|分鐘|分|min(?:ute)?s?|小时|小時|時間|hours?|hrs?|天|日|days?|周|週間|週|weeks?|个月|個月|か月|ヶ月|月|months?|年|years?)\s*(?:前|ago)/i.exec(
			relativeText,
		)

	if (!match) return undefined
	const unit = match[2].toLowerCase()

	const seconds = /^(?:年|year)/.test(unit)
		? 365 * 86400
		: /^(?:个月|個月|か月|ヶ月|月|month)/.test(unit)
			? 30 * 86400
			: /^(?:周|週|week)/.test(unit)
				? 7 * 86400
				: /^(?:天|日|day)/.test(unit)
					? 86400
					: /^(?:小时|小時|時間|hour|hr)/.test(unit)
						? 3600
						: /^(?:分钟|分鐘|分|min)/.test(unit)
							? 60
							: 1

	return now - Number(match[1]) * seconds * 1000
}

function mediaKind(
	value: YouTubeResponse,
	renderer: string,
	title: string,
	duration: number,
): YouTubeMediaKind {
	const badges = JSON.stringify([value.badges, value.thumbnailOverlays])

	if (
		value.isLive === true ||
		value.isLiveNow === true ||
		/(?:"LIVE"|BADGE_STYLE_TYPE_LIVE|LIVE_NOW|直播|生配信)/i.test(badges) ||
		/(?:\blive stream\b|\blivestream\b|直播|生配信)/i.test(title)
	)
		return 'live'

	if (
		find(value.navigationEndpoint, 'reelWatchEndpoint') ||
		(duration > 0 &&
			duration <= 65 &&
			(/#shorts\b/i.test(title) ||
				/^(?:videoRenderer|gridVideoRenderer|playlistVideoRenderer)$/.test(
					renderer,
				)))
	)
		return 'short'
	const videoType = string(find(value, 'musicVideoType'))

	if (videoType === 'MUSIC_VIDEO_TYPE_ATV') return 'song'

	if (
		/(?:MUSIC_VIDEO_TYPE_OMV|MUSIC_VIDEO_TYPE_UGC)/.test(videoType) ||
		/^(?:videoRenderer|gridVideoRenderer|playlistVideoRenderer)$/.test(
			renderer,
		) ||
		/\bMV\b|\bPV\b|music video/i.test(title)
	)
		return 'mv'

	return 'song'
}

function itemRenderer(
	value: YouTubeResponse,
	section: string,
	renderer: string,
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
	const titleRunEndpoint = object(object(runs(titleNode)[0]).navigationEndpoint)

	const videoId =
		string(at(endpoint, 'watchEndpoint', 'videoId')) ||
		string(at(endpoint, 'reelWatchEndpoint', 'videoId')) ||
		string(value.videoId) ||
		string(at(value, 'playlistItemData', 'videoId')) ||
		string(at(titleRunEndpoint, 'watchEndpoint', 'videoId')) ||
		string(find(value.overlay, 'videoId'))

	const subtitleNode =
		value.subtitle ??
		columns[1] ??
		value.shortBylineText ??
		value.longBylineText ??
		value.ownerText

	const subtitle = text(subtitleNode)

	const metadataNodes = [
		subtitleNode,
		...columns.slice(1),
		value.ownerText,
		value.shortBylineText,
		value.longBylineText,
	]

	const metadataRuns = metadataNodes.flatMap(runs)

	if (VIDEO_ID.test(videoId)) {
		const artistRun = metadataRuns.find((run) =>
			string(
				at(run, 'navigationEndpoint', 'browseEndpoint', 'browseId'),
			).startsWith('UC'),
		)

		const channel = string(
			at(artistRun, 'navigationEndpoint', 'browseEndpoint', 'browseId'),
		)

		const artistName =
			string(object(artistRun).text) ||
			text(value.ownerText) ||
			text(value.shortBylineText) ||
			string(object(runs(subtitleNode)[0]).text) ||
			subtitle.split(' • ')[0]

		const metadata = metadataNodes
			.map(text)
			.join(' • ')
			.split(/[•·]/)
			.map((part) => part.trim())

		const time =
			text(
				at(
					array(value.fixedColumns)[0],
					'musicResponsiveListItemFixedColumnRenderer',
					'text',
				),
			) ||
			text(value.lengthText) ||
			metadata.find((part) => durationSeconds(part) > 0) ||
			''

		const duration = durationSeconds(time) || Number(value.lengthSeconds) || 0

		const publishedTimeText =
			text(value.publishedTimeText) ||
			metadata.find((part) => parseRelativeTimeToMs(part, 0) !== undefined) ||
			undefined

		return {
			kind: 'song',
			videoId,
			title,
			artistName,
			artistUrl: channel ? `https://www.youtube.com/channel/${channel}` : '',
			artistChannelId: channel || undefined,
			artistAvatarUrl:
				cover(value.channelThumbnailSupportedRenderers) ?? cover(value.avatar),
			coverUrl: cover(value.thumbnail ?? value.thumbnailRenderer),
			duration,
			publishedTimeText,
			publishedAtEstimate: publishedTimeText
				? parseRelativeTimeToMs(publishedTimeText)
				: undefined,
			viewCountText:
				text(value.shortViewCountText) ||
				text(value.viewCountText) ||
				metadata.find((part) =>
					/(?:views?|次观看|次播放|回視聴|回再生)/i.test(part),
				) ||
				undefined,
			mediaKind: mediaKind(value, renderer, title, duration),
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

const deduplicate = (items: YouTubeItem[]): YouTubeItem[] =>
	Array.from(
		new Map(items.map((item) => [youtubeItemKey(item), item])).values(),
	)

/** Keep shelf structure while retaining the legacy, deduplicated flat item list. */
export function parseYouTubeBrowsePage(
	response: YouTubeResponse,
): YouTubeBrowsePage {
	const items: YouTubeItem[] = []
	const shelves: YouTubeShelf[] = []
	const chips: YouTubeChip[] = []
	let continuation: string | null = null

	function visit(
		value: YouTubeValue,
		section = '',
		allowContinuation = true,
		target = items,
	) {
		if (Array.isArray(value)) {
			value.forEach((child) => visit(child, section, allowContinuation, target))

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
			'playlistPanelVideoRenderer',
		]) {
			if (key in node) {
				const item = itemRenderer(object(node[key]), section, key)

				if (item) target.push(item)

				return
			}
		}

		if (node.chipCloudChipRenderer) {
			const chip = object(node.chipCloudChipRenderer)
			const browse = object(at(chip, 'navigationEndpoint', 'browseEndpoint'))
			const label = text(chip.text)
			const browseId = string(browse.browseId)

			if (label && browseId)
				chips.push({
					label,
					browseId,
					params: string(browse.params) || undefined,
					selected: chip.isSelected === true,
				})

			return
		}

		for (const key of [
			'musicCarouselShelfRenderer',
			'musicShelfRenderer',
			'musicCardShelfRenderer',
		]) {
			if (!node[key]) continue
			const shelf = object(node[key])

			const title =
				key === 'musicCardShelfRenderer'
					? text(find(shelf.header, 'title')) || '最佳匹配'
					: text(shelf.title) || text(find(shelf.header, 'title'))

			const shelfItems: YouTubeItem[] = []

			if (key === 'musicCardShelfRenderer') {
				const top = itemRenderer(shelf, title, key)

				if (top) shelfItems.push(top)
			}

			visit(
				shelf.contents,
				title,
				key !== 'musicCarouselShelfRenderer' && allowContinuation,
				shelfItems,
			)

			if (key !== 'musicCarouselShelfRenderer' && allowContinuation)
				visit({ continuations: shelf.continuations ?? [] }, title)

			const more = object(
				find(
					shelf.moreContentButton ?? shelf.bottomEndpoint ?? shelf.header,
					'browseEndpoint',
				),
			)

			shelves.push({
				title,
				items: deduplicate(shelfItems),
				moreBrowseId: string(more.browseId) || undefined,
				moreParams: string(more.params) || undefined,
			})
			target.push(...shelfItems)

			return
		}

		if (node.continuationItemRenderer) {
			if (allowContinuation)
				continuation =
					string(find(node.continuationItemRenderer, 'token')) || continuation

			return
		}

		if (allowContinuation && node.continuations)
			continuation =
				string(find(node.continuations, 'continuation')) || continuation

		for (const [key, child] of Object.entries(node)) {
			if (
				[
					'menu',
					'navigationEndpoint',
					'overlay',
					'trackingParams',
					'continuations',
					'microformat',
					'frameworkUpdates',
					'automixPreviewVideoRenderer',
				].includes(key)
			)
				continue

			// Headers may contain chips, but must not inject header songs into the list.
			if (key === 'header') {
				visitChips(child)
				continue
			}

			visit(child, section, allowContinuation, target)
		}
	}

	function visitChips(value: YouTubeValue) {
		const node = object(value)

		if (node.chipCloudChipRenderer) {
			visit(value)

			return
		}

		for (const child of Array.isArray(value) ? value : Object.values(node))
			visitChips(child)
	}

	for (const key of [
		'contents',
		'continuationContents',
		'onResponseReceivedActions',
		'onResponseReceivedEndpoints',
	]) {
		if (response[key]) visit(response[key])
	}

	if (
		![
			'contents',
			'continuationContents',
			'onResponseReceivedActions',
			'onResponseReceivedEndpoints',
		].some((key) => response[key])
	)
		visit(response)
	visitChips(response.header)

	const result: YouTubeBrowsePage = {
		items: deduplicate(items),
		shelves,
		chips: Array.from(
			new Map(
				chips.map((chip) => [`${chip.browseId}:${chip.params ?? ''}`, chip]),
			).values(),
		),
		continuation,
	}

	const header = object(
		find(response, 'musicResponsiveHeaderRenderer') ??
			find(response, 'musicDetailHeaderRenderer') ??
			find(response, 'musicImmersiveHeaderRenderer') ??
			find(response, 'musicVisualHeaderRenderer'),
	)

	const headerTitle = text(header.title)

	if (headerTitle)
		result.header = {
			title: headerTitle,
			subtitle: [text(header.subtitle), text(header.secondSubtitle)]
				.filter(Boolean)
				.join(' · '),
			coverUrl: cover(header.thumbnail ?? header.foregroundThumbnail ?? header),
		}

	if (result.header) {
		const subscribed = find(header, 'subscribed')
		const likeStatus = string(find(header, 'likeStatus'))

		if (subscribed === true || subscribed === false)
			result.header.saved = subscribed
		else if (['LIKE', 'INDIFFERENT', 'DISLIKE'].includes(likeStatus))
			result.header.saved = likeStatus === 'LIKE'
	}

	return result
}

export function parseYouTubeRadioPage(
	response: YouTubeResponse,
): YouTubeBrowsePage {
	const panel =
		find(response, 'playlistPanelRenderer') ??
		find(response, 'playlistPanelContinuation')

	return parseYouTubeBrowsePage(panel ? { contents: panel } : response)
}

export function parseYouTubeSearchPage(
	response: YouTubeResponse,
): YouTubeBrowsePage {
	return parseYouTubeBrowsePage(response)
}

export function youtubeItemKey(item: YouTubeItem): string {
	return item.kind === 'song'
		? `song:${item.videoId}`
		: `${item.kind}:${item.browseId}`
}

export function isCleanMusicUpload(
	song: YouTubeSongItem,
	{ filterNoise = true }: { filterNoise?: boolean } = {},
): boolean {
	if (!filterNoise) return true

	return (
		song.mediaKind !== 'short' &&
		song.mediaKind !== 'live' &&
		!/#shorts\b/i.test(song.title) &&
		!(
			song.duration > 900 && !/(?:album|专辑|專輯|アルバム)/i.test(song.title)
		) &&
		!NOISE.test(song.title)
	)
}

export function isSubscribedMusicUpload(
	song: YouTubeSongItem,
	artists: { ids: Set<string>; names: Set<string> },
): boolean {
	const id = song.artistChannelId || song.artistUrl.split('/').at(-1) || ''

	return (
		(artists.ids.has(id) ||
			artists.names.has(song.artistName.trim().toLowerCase())) &&
		isCleanMusicUpload(song)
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
