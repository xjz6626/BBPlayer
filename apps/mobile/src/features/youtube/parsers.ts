import { editablePlaylistId } from '@/features/youtube/playlistLogic'
import { resolveYouTubeImageUrl } from '@/utils/imageUrl'

import type { YouTubeResponse, YouTubeValue } from './schema'
import type {
	YouTubeBrowsePage,
	YouTubeChip,
	YouTubeCollectionItem,
	YouTubeItem,
	YouTubeMediaKind,
	YouTubeShelf,
	YouTubeSongItem,
} from './types'

const object = (value: YouTubeValue): YouTubeResponse =>
	// eslint-disable-next-line anti-slop/no-runtime-typeof -- JSON is already parsed at the API boundary; each renderer access must remain O(1).
	typeof value === 'object' && value !== null && !Array.isArray(value)
		? value
		: {}

const array = (value: YouTubeValue): YouTubeValue[] =>
	Array.isArray(value) ? value : []

const string = (value: YouTubeValue): string =>
	// eslint-disable-next-line anti-slop/no-runtime-typeof -- Decode individual renderer fields without recursively validating the external JSON tree.
	typeof value === 'string' ? value : ''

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

	return resolveYouTubeImageUrl(best, 720) ?? null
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

const MEDIA_LABEL =
	/^(?:歌曲|视频|单曲|专辑|播放列表|音乐人|歌手|艺人|播客|song|video|single|album|ep|playlist|artist|podcast|mv|pv|曲|動画|シングル|アルバム|プレイリスト)$/i

function isArtistMetadata(part: string): boolean {
	return (
		!part ||
		MEDIA_LABEL.test(part) ||
		/^[\s•·・—,、-]+$/.test(part) ||
		durationSeconds(part) > 0 ||
		/(?:次观看|次播放|播放次[数數]|位订阅者|每月听众|views?|plays?|subscribers?|listeners?)/i.test(
			part,
		) ||
		/^\d{4}年?$/.test(part) ||
		parseRelativeTimeToMs(part, 0) !== undefined
	)
}

function extractArtistName(
	artistRun: YouTubeValue,
	...nodes: YouTubeValue[]
): string {
	const linkedArtist = string(object(artistRun).text).trim()

	if (linkedArtist) return linkedArtist

	for (const node of nodes) {
		let parts = text(node).split(/[•·・]/)

		// Without bullets, metadata can still occupy separate runs. Join adjacent
		// name fragments so styling runs such as "Kasane " + "Teto" stay intact.
		if (parts.length === 1 && runs(node).length > 1) {
			let name = ''

			for (const run of runs(node)) {
				const fragment = string(object(run).text)

				if (fragment.trim() && isArtistMetadata(fragment.trim())) {
					if (name.trim()) break
					continue
				}

				name += fragment
			}

			parts = [name]
		}

		for (const token of parts) {
			const part = token.trim()

			if (!isArtistMetadata(part)) return part
		}
	}

	return ''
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

		const artistName = extractArtistName(
			artistRun,
			value.ownerText,
			value.shortBylineText,
			value.longBylineText,
			subtitleNode,
			...columns.slice(2),
		)

		const metadata = metadataNodes
			.map(text)
			.join(' • ')
			.split(/[•·・]/)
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
			subtitle,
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
		editable: value.isEditable === true,
		owned:
			value.owned === true ||
			value.isOwned === true ||
			string(at(find(value.menu, 'playlistEditorEndpoint'), 'playlistId')) ===
				browseId.replace(/^VL/, '') ||
			string(at(find(value.menu, 'deletePlaylistEndpoint'), 'playlistId')) ===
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

		if (node.playlistPanelVideoWrapperRenderer) {
			visit(
				at(node.playlistPanelVideoWrapperRenderer, 'primaryRenderer'),
				section,
				allowContinuation,
				target,
			)

			return
		}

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

			const top =
				key === 'musicCardShelfRenderer'
					? itemRenderer(shelf, title, key)
					: null

			if (top) shelfItems.push(top)

			visit(
				shelf.contents,
				title,
				key !== 'musicCarouselShelfRenderer' && allowContinuation,
				shelfItems,
			)

			if (top?.kind === 'artist') {
				// Artist top results omit the artist from their popular-song rows.
				for (const item of shelfItems) {
					if (item.kind !== 'song' || item.artistName) continue
					item.artistName = top.title
					item.artistChannelId ||= top.browseId
					item.artistUrl ||= `https://www.youtube.com/channel/${top.browseId}`
				}
			}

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

export function extractYouTubeRadioAutomix(response: YouTubeResponse) {
	const endpoint = object(
		at(
			find(response, 'automixPreviewVideoRenderer'),
			'content',
			'automixPlaylistVideoRenderer',
			'navigationEndpoint',
			'watchPlaylistEndpoint',
		),
	)

	const playlistId = string(endpoint.playlistId)
	const params = string(endpoint.params) || undefined

	return playlistId ? { playlistId, params } : null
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

/** The add-to-playlist endpoint returns only the account's writable targets. */
export function parseAddToPlaylistOptions(
	response: YouTubeResponse,
): YouTubeCollectionItem[] {
	const result = new Map<string, YouTubeCollectionItem>()

	function visit(value: YouTubeValue) {
		const node = object(value)
		const option = object(node.playlistAddToOptionRenderer)
		const id = editablePlaylistId(string(option.playlistId))
		const title = text(option.title).trim()

		if (
			id &&
			title &&
			option.isEditable !== false &&
			option.disabled !== true
		) {
			const contains = string(option.containsSelectedVideos)
			const privacy = string(option.privacy ?? option.privacyStatus)
			result.set(id, {
				kind: 'playlist',
				browseId: `VL${id}`,
				title,
				subtitle: '我的歌单',
				coverUrl: cover(option),
				owned: true,
				editable: true,
				containsSelectedVideos:
					contains === 'ALL' || contains === 'SOME' ? contains : 'NONE',
				privacyStatus:
					privacy === 'PRIVATE' ||
					privacy === 'UNLISTED' ||
					privacy === 'PUBLIC'
						? privacy
						: undefined,
			})
		}

		for (const child of Array.isArray(value) ? value : Object.values(node))
			visit(child)
	}

	visit(response)

	return [...result.values()]
}

export function parseCreatedPlaylistId(
	response: YouTubeResponse,
): string | null {
	return editablePlaylistId(string(response.playlistId))
}

export function parseYouTubePlaylistMembershipPage(response: YouTubeResponse) {
	const shelf =
		find(response.contents, 'musicPlaylistShelfRenderer') ??
		find(response.continuationContents, 'musicPlaylistShelfContinuation')

	const append = find(
		response.onResponseReceivedActions ?? response.onResponseReceivedEndpoints,
		'appendContinuationItemsAction',
	)

	const rows = shelf
		? (at(shelf, 'contents') ?? [])
		: at(append, 'continuationItems')

	if (!Array.isArray(rows)) throw new Error('未能读取 YouTube Music 歌单曲目')

	const videoIds: string[] = []

	for (const row of rows) {
		const item = object(at(row, 'musicResponsiveListItemRenderer'))

		const videoId =
			string(at(item.playlistItemData, 'videoId')) ||
			string(at(item.navigationEndpoint, 'watchEndpoint', 'videoId')) ||
			string(find(item.overlay, 'videoId')) ||
			string(find(item.menu, 'removedVideoId'))

		if (VIDEO_ID.test(videoId)) videoIds.push(videoId)
	}

	return {
		videoIds,
		continuation:
			string(find(at(rows.at(-1), 'continuationItemRenderer'), 'token')) ||
			string(find(at(shelf, 'continuations'), 'continuation')) ||
			null,
	}
}

export interface PlaylistEditResult {
	status: 'added' | 'duplicate'
}

export class PlaylistDedupeOptionError extends Error {
	constructor() {
		super('YouTube Music 拒绝了歌单去重选项')
	}
}

export function parsePlaylistEditResult(
	response: YouTubeResponse,
): PlaylistEditResult {
	const messages: string[] = []
	const toastMessages: string[] = []
	let hasErrorAlert = false

	function visit(value: YouTubeValue, currentMessages = messages) {
		const node = object(value)

		if (node.text) currentMessages.push(text(node.text))

		if (node.message) currentMessages.push(text(node.message))

		if (object(node.alertRenderer).type === 'ERROR') hasErrorAlert = true

		if (Array.isArray(value)) {
			for (const child of value) visit(child, currentMessages)

			return
		}

		for (const [key, child] of Object.entries(node))
			visit(child, key === 'addToToastAction' ? toastMessages : currentMessages)
	}

	visit(response)
	const message = messages.join(' ')
	const allMessages = `${message} ${toastMessages.join(' ')}`
	const error = object(response.error)

	const failed =
		response.error ||
		hasErrorAlert ||
		/^(?:STATUS_FAILED|STATUS_ERROR|FAILED)$/.test(string(response.status))

	if (
		error.code === 403 ||
		error.status === 'PERMISSION_DENIED' ||
		/permission|forbidden|not allowed|权限|无权/i.test(allMessages)
	)
		throw new Error('没有此 YouTube Music 歌单的编辑权限')

	if (
		error.code === 401 ||
		error.status === 'UNAUTHENTICATED' ||
		/sign.?in|log.?in|登录/i.test(allMessages)
	)
		throw new Error('请重新登录 YouTube Music 后再添加')

	// Successful add toasts can contain 已添加. A failed edit can use the same wording for a duplicate.
	if (
		find(response, 'confirmDialogEndpoint') ||
		find(response, 'confirmDialogRenderer') ||
		/duplicate|already (?:in|exists|contains|added)|已(?:在|存在|包含|添加)|重复/i.test(
			failed ? allMessages : message,
		)
	)
		return { status: 'duplicate' }

	if (failed) {
		if (error.code === 400 || /\bdedupe[_ ]?option/i.test(allMessages))
			throw new PlaylistDedupeOptionError()

		throw new Error('YouTube Music 未能添加歌曲，请稍后重试')
	}

	if (
		response.status === 'STATUS_SUCCEEDED' ||
		find(response, 'playlistEditVideoAddedResultData') ||
		find(response, 'addToToastAction')
	)
		return { status: 'added' }
	throw new Error('未能确认歌曲是否加入歌单，请刷新后查看')
}
