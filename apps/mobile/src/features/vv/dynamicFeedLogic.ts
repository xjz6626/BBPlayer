import { classifyVocalContent } from '@/features/vv/classifier'
import type {
	DynamicSourceTab,
	UnifiedDynamicEntry,
	UnifiedDynamicPage,
	UnifiedFollowedCreator,
} from '@/features/vv/dynamicModels'
import {
	toUnifiedBilibiliTrack,
	toUnifiedYouTubeTrack,
} from '@/features/vv/types'
import { isCleanMusicUpload } from '@/features/youtube/parsers'
import type {
	SubscribedArtistList,
	YouTubeBrowsePage,
	YouTubeItem,
	YouTubeSongItem,
} from '@/features/youtube/types'
import type { BilibiliDynamicItem } from '@/types/apis/bilibili-dynamic'
import {
	getBilibiliDynamicArchiveSource,
	mapBilibiliDynamicItemToTrack,
} from '@/utils/bilibili-dynamic'
import { formatRelativeTime } from '@/utils/time'

export const TARGET_ITEMS_PER_PAGE = 10
export const MAX_AUTO_FETCH_PAGES = 2
const HOUR = 60 * 60 * 1000

export function resolveDynamicSources(
	requestedSource: DynamicSourceTab,
	creator: UnifiedFollowedCreator | undefined,
	accounts: { bilibili: boolean; youtube: boolean },
	supportsYouTube: boolean,
) {
	const source = supportsYouTube ? requestedSource : 'bilibili'
	const hasYouTube = supportsYouTube && accounts.youtube

	const selectedCreator =
		creator &&
		accounts[creator.source] &&
		(creator.source !== 'youtube' || supportsYouTube) &&
		source === creator.source
			? creator
			: undefined

	return {
		source,
		selectedCreator,
		bEnabled: accounts.bilibili && source === 'bilibili',
		yEnabled: hasYouTube && source === 'youtube',
		requiresLogin: source === 'youtube' ? !hasYouTube : !accounts.bilibili,
	}
}

export function getNextDynamicCursor(
	last: UnifiedDynamicPage,
	pages: UnifiedDynamicPage[],
) {
	const next = last.continuation

	return next && !pages.some((page) => page.consumedCursors.includes(next))
		? next
		: undefined
}

export interface YouTubeDynamicDependencies {
	browse: (id: string, cursor: string | null) => Promise<YouTubeBrowsePage>
	newReleases: () => Promise<YouTubeBrowsePage>
	subscribedArtists: () => Promise<SubscribedArtistList>
}

export interface YouTubeDynamicOptions {
	cursor: string | null
	filterNoise: boolean
	creator?: UnifiedFollowedCreator
	signal?: AbortSignal
	now?: number
}

function normalizedName(name: string) {
	return name
		.normalize('NFKC')
		.replace(/\s*[-–]\s*Topic$/i, '')
		.trim()
		.toLowerCase()
}

function matchesArtist(text: string, name: string) {
	const normalized = normalizedName(text)
	const artist = normalizedName(name)

	if (!artist) return false

	if (normalized === artist) return true
	// Match complete credit names, never a substring such as Eve in Every Day.
	const escaped = artist.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

	return new RegExp(
		`(?:^|[^\\p{L}\\p{N}])${escaped}(?=$|[^\\p{L}\\p{N}])`,
		'u',
	).test(normalized)
}

function followedCreator(item: YouTubeItem, list: SubscribedArtistList) {
	const channel =
		item.kind === 'song'
			? item.artistChannelId || item.artistUrl.match(/(UC[A-Za-z0-9_-]+)/)?.[1]
			: undefined

	const credit = item.kind === 'song' ? item.artistName : item.subtitle

	if (
		!(channel && list.ids.has(channel)) &&
		![...list.names].some((name) => matchesArtist(credit, name))
	)
		return undefined

	const artist =
		list.artists.find((candidate) => candidate.browseId === channel) ??
		list.artists.find((candidate) => matchesArtist(credit, candidate.title))

	if (!artist) return undefined

	return {
		key: `youtube::${artist.browseId}`,
		source: 'youtube',
		id: artist.browseId,
		name: artist.title,
		avatarUrl: list.avatarByChannelId.get(artist.browseId) ?? artist.coverUrl,
		youtubeBrowseId: artist.browseId,
	} satisfies UnifiedFollowedCreator
}

/** Unknown dates spread across the last 6–54 hours, stable across rerenders. */
function recentEstimate(id: string, now: number) {
	let hash = 0

	for (const char of id) hash = (hash * 31 + char.charCodeAt(0)) >>> 0

	return now - (6 + (hash % 49)) * HOUR
}

function songEntry(
	song: YouTubeSongItem,
	creator: UnifiedFollowedCreator,
	now: number,
	release: boolean,
): UnifiedDynamicEntry {
	const enriched: YouTubeSongItem = {
		...song,
		artistChannelId: creator.id,
		artistAvatarUrl: song.artistAvatarUrl || creator.avatarUrl,
		artistName: song.artistName || creator.name,
	}

	const track = toUnifiedYouTubeTrack(enriched)

	return {
		id: track.uniqueKey,
		source: 'youtube',
		authorId: creator.id,
		authorName: creator.name,
		authorAvatarUrl: enriched.artistAvatarUrl ?? null,
		publishedAtMs:
			song.publishedAtEstimate || recentEstimate(track.uniqueKey, now),
		timeDisplay: song.publishedTimeText || '近期发行',
		actionText: release
			? '发布了新单曲'
			: song.mediaKind === 'mv'
				? '发布了新 MV'
				: '发布了新曲',
		textContent: '',
		mediaKind: song.mediaKind === 'mv' ? 'mv' : 'song',
		viewCountText: song.viewCountText,
		badges: [...(release ? ['新发行'] : []), ...track.badges],
		track,
	}
}

function collectionEntry(
	item: Exclude<YouTubeItem, YouTubeSongItem>,
	creator: UnifiedFollowedCreator,
	now: number,
): UnifiedDynamicEntry {
	const id = `youtube::${item.kind}:${item.browseId}`
	const single = /\bsingle\b|单曲|單曲|シングル/i.test(item.subtitle)

	return {
		id,
		source: 'youtube',
		authorId: creator.id,
		authorName: creator.name,
		authorAvatarUrl: creator.avatarUrl,
		publishedAtMs: recentEstimate(id, now),
		timeDisplay: '近期发行',
		actionText:
			item.kind === 'playlist'
				? '发布了新歌单'
				: single
					? '发布了新单曲'
					: '发布了新专辑',
		textContent: item.subtitle,
		mediaKind: single ? 'song' : 'album',
		badges: [
			'新发行',
			...classifyVocalContent({ title: item.title, artistName: creator.name })
				.badges,
		],
		collection: item,
	}
}

export function parseYouTubeArtistDynamicPage(
	page: YouTubeBrowsePage,
	creator: UnifiedFollowedCreator,
	filterNoise: boolean,
	now = Date.now(),
): UnifiedDynamicEntry[] {
	const shelves = page.shelves.filter(
		(shelf) =>
			!/粉丝|相关艺人|相似艺人|similar artists|fans might|related artists|featured on|appears on/i.test(
				shelf.title,
			) &&
			/最新|发行|歌曲|单曲|专辑|视频|releases|songs|singles|albums|videos|曲|動画|シングル|アルバム/i.test(
				shelf.title,
			),
	)

	const items =
		page.shelves.length > 0
			? shelves.flatMap((shelf) => shelf.items)
			: page.items

	const entries: UnifiedDynamicEntry[] = []

	for (const item of items) {
		if (item.kind === 'artist') continue

		if (item.kind === 'song') {
			if (isCleanMusicUpload(item, { filterNoise }))
				entries.push(
					songEntry(
						item,
						creator,
						now,
						/发行|release|シングル/i.test(item.section ?? ''),
					),
				)
		} else if (
			!filterNoise ||
			!classifyVocalContent({ title: item.title }).isNoise
		) {
			entries.push(collectionEntry(item, creator, now))
		}
	}

	return mergeDynamicFeeds([], entries)
}

/** Network orchestration with injected I/O so pagination is testable without React Native. */
export async function fetchYouTubeDynamicPageWith(
	dependencies: YouTubeDynamicDependencies,
	options: YouTubeDynamicOptions,
): Promise<UnifiedDynamicPage> {
	const { cursor, filterNoise, creator, signal, now = Date.now() } = options
	signal?.throwIfAborted()

	if (creator?.source === 'youtube') {
		const page = await dependencies.browse(
			creator.youtubeBrowseId ?? creator.id,
			cursor,
		)

		signal?.throwIfAborted()

		return {
			items: parseYouTubeArtistDynamicPage(page, creator, filterNoise, now),
			continuation: page.continuation === cursor ? null : page.continuation,
			consumedCursors: cursor ? [cursor] : [],
		}
	}

	const listPromise = dependencies.subscribedArtists()

	const subscriptions = async (): Promise<UnifiedDynamicPage> => {
		// The first feed request does not need the followed-artist whitelist.
		const [list, firstPage] = await Promise.all([
			listPromise,
			dependencies.browse('FEsubscriptions', cursor),
		])

		signal?.throwIfAborted()
		const entries = new Map<string, UnifiedDynamicEntry>()
		const seen = new Set<string>(cursor ? [cursor] : [])
		let next = cursor

		for (let round = 0; round < MAX_AUTO_FETCH_PAGES; round++) {
			signal?.throwIfAborted()

			const page =
				round === 0
					? firstPage
					: await dependencies.browse('FEsubscriptions', next)

			signal?.throwIfAborted()

			for (const item of page.items) {
				if (item.kind !== 'song' || !isCleanMusicUpload(item, { filterNoise }))
					continue
				const author = followedCreator(item, list)

				if (!author) continue
				const entry = songEntry(item, author, now, false)

				if (!entries.has(entry.id)) entries.set(entry.id, entry)
			}

			next = page.continuation

			if (!next || seen.has(next)) {
				next = null
				break
			}

			if (
				entries.size >= TARGET_ITEMS_PER_PAGE ||
				round + 1 === MAX_AUTO_FETCH_PAGES
			)
				break
			seen.add(next)
		}

		return {
			items: [...entries.values()],
			continuation: next,
			consumedCursors: [...seen],
		}
	}

	const [feed, releases] = await Promise.allSettled([
		subscriptions(),
		cursor === null ? dependencies.newReleases() : Promise.resolve(null),
	])

	signal?.throwIfAborted()

	if (feed.status === 'rejected') throw feed.reason
	const list = await listPromise
	const entries = new Map(feed.value.items.map((entry) => [entry.id, entry]))

	if (releases.status === 'fulfilled' && releases.value) {
		for (const item of releases.value.items) {
			if (item.kind === 'artist') continue
			const author = followedCreator(item, list)

			if (!author) continue

			if (item.kind === 'song' && !isCleanMusicUpload(item, { filterNoise }))
				continue

			if (
				item.kind !== 'song' &&
				filterNoise &&
				classifyVocalContent({ title: item.title }).isNoise
			)
				continue

			const release =
				item.kind === 'song'
					? songEntry(item, author, now, true)
					: collectionEntry(item, author, now)

			const existing = entries.get(release.id)
			entries.set(
				release.id,
				existing
					? {
							...existing,
							actionText: release.actionText,
							badges: [...new Set([...release.badges, ...existing.badges])],
						}
					: release,
			)
		}
	}

	if (cursor === null && entries.size < 4 && list.artists.length > 0) {
		const artistFeeds = await Promise.allSettled(
			list.artists.slice(0, 4).map(async (artist) => {
				const page = await dependencies.browse(artist.browseId, null)
				signal?.throwIfAborted()

				return parseYouTubeArtistDynamicPage(
					page,
					{
						key: `youtube::${artist.browseId}`,
						source: 'youtube',
						id: artist.browseId,
						name: artist.title,
						avatarUrl:
							list.avatarByChannelId.get(artist.browseId) ?? artist.coverUrl,
						youtubeBrowseId: artist.browseId,
					},
					filterNoise,
					now,
				)
			}),
		)

		signal?.throwIfAborted()

		for (const result of artistFeeds) {
			if (result.status !== 'fulfilled') continue

			for (const entry of result.value) {
				if (!entries.has(entry.id)) entries.set(entry.id, entry)
			}
		}
	}

	return { ...feed.value, items: mergeDynamicFeeds([], [...entries.values()]) }
}

// Dynamic archives have no tid. Keep all ordinary uploads regardless of scene recognition.
const BILIBILI_NOISE =
	/直播(?:回放|录像|切片)?|杂谈|雜談|雑談|生配信|配信アーカイブ|教程|教学|教學|开箱|開箱|抽奖|抽獎|\b(?:tutorial|unboxing|livestream|live stream|giveaway)\b/i

export function mapBilibiliDynamicEntry(
	item: BilibiliDynamicItem,
	{ filterNoise = true }: { filterNoise?: boolean } = {},
): UnifiedDynamicEntry | null {
	if (!item.visible) return null
	const source = getBilibiliDynamicArchiveSource(item)
	const originalTrack = mapBilibiliDynamicItemToTrack(item)

	if (filterNoise && (!source || !originalTrack)) return null

	if (
		filterNoise &&
		source &&
		originalTrack &&
		(BILIBILI_NOISE.test(source.archive.title) ||
			(originalTrack.duration > 900 &&
				!/album|专辑|專輯|アルバム/i.test(source.archive.title)))
	)
		return null
	const author = item.modules.module_author

	const track = originalTrack
		? toUnifiedBilibiliTrack(originalTrack)
		: undefined

	return {
		id: `bilibili::dynamic:${item.id_str}`,
		source: 'bilibili',
		authorId: String(author.mid),
		authorName: author.name,
		authorAvatarUrl: author.face,
		publishedAtMs: author.pub_ts * 1000,
		timeDisplay: author.pub_time || formatRelativeTime(author.pub_ts * 1000),
		actionText: author.pub_action,
		textContent:
			item.modules.module_dynamic.desc?.text ??
			item.modules.module_dynamic.major?.opus?.summary.text ??
			'',
		mediaKind: 'video',
		viewCountText: source?.archive.stat.play,
		badges: track?.badges ?? [],
		track,
		rawBilibili: item,
	}
}

export function mergeDynamicFeeds(
	bilibili: readonly UnifiedDynamicEntry[],
	youtube: readonly UnifiedDynamicEntry[],
): UnifiedDynamicEntry[] {
	const entries = new Map<string, UnifiedDynamicEntry>()

	for (const item of [...bilibili, ...youtube]) {
		if (!entries.has(item.id)) entries.set(item.id, item)
	}

	return [...entries.values()].sort((a, b) => b.publishedAtMs - a.publishedAtMs)
}

export function interleaveFollowedCreators(
	bilibili: readonly UnifiedFollowedCreator[],
	youtube: readonly UnifiedFollowedCreator[],
): UnifiedFollowedCreator[] {
	const result = new Map<string, UnifiedFollowedCreator>()

	for (let i = 0; i < Math.max(bilibili.length, youtube.length); i++) {
		if (bilibili[i]) result.set(bilibili[i].key, bilibili[i])

		if (youtube[i]) result.set(youtube[i].key, youtube[i])
	}

	return [...result.values()]
}

/** Account discovery may finish after mount; a manual choice always wins. */
export function resolveInitialDynamicSource(
	accounts: { bilibili: boolean; youtube: boolean },
	supportsYouTube: boolean,
): DynamicSourceTab {
	return supportsYouTube && accounts.youtube && !accounts.bilibili
		? 'youtube'
		: 'bilibili'
}
