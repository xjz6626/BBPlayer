import type {
	BilibiliTrack,
	BilibiliVideoDetails,
	UnifiedTrack,
	VVScene,
	VVSourceFilter,
	WeeklyVocalRankItem,
	WeeklyVocalRankItemType,
	WeeklyVocalRankResult,
	WeeklyVocalRankSection,
	YouTubeShelf,
} from '../types/media.ts'

import { VV_DISCOVER_TAGS } from './catalog.ts'
import {
	classifyVocalContent,
	interleaveTracks,
	toUnifiedBilibiliTrack,
} from './classifier.ts'

export interface VVTasteProfile {
	topArtistNames: ReadonlySet<string>
	topTagIds: readonly string[]
}

export interface BilibiliRecommendationItem {
	goto: string
	bvid?: string
	title: string
	duration?: number
}

const TAG_ALIASES = new Map<string, RegExp>([
	['luotianyi', /洛天依|luo\s*tianyi/i],
	['stardust', /星[尘塵]|stardust/i],
	['yuezhengling', /乐正绫|樂正綾|yuezheng\s*ling/i],
	['shian', /诗岸|詩岸|\bshian\b/i],
	['yanhe', /言和|yan\s*he/i],
	['miku', /初音(?:ミク|未来|未來)|\bmiku\b/i],
	['teto', /重音(?:テト|teto)|\bteto\b/i],
	['kafu', /可不|\bkafu\b/i],
	['kagamine', /鏡音|镜音|kagamine/i],
	['vocaloid-jp', /ボカロ|vocaloid|日v|日术力口/i],
	['anisong', /动漫|アニメ|anisong|\banime\b|\b(?:op|ed)\b/i],
	['anime-ost', /剧伴|劇伴|\bost\b/i],
])

export function matchTasteTags(content: string): string[] {
	const normalized = content.normalize('NFKC').toLowerCase()

	return VV_DISCOVER_TAGS.flatMap((tag) => {
		const terms = [
			tag.name.split(' ')[0],
			tag.bilibiliQuery.split(' ')[0],
			tag.youtubeQuery.split(' ')[0],
		]

		return TAG_ALIASES.get(tag.id)?.test(normalized) ||
			terms.some((term) => normalized.includes(term.toLowerCase()))
			? [tag.id]
			: []
	})
}

/** Reject obvious non-songs before spending a detail request. */
export function isBilibiliFeedCandidate(
	item: BilibiliRecommendationItem,
): item is BilibiliRecommendationItem & { bvid: string } {
	return (
		item.goto === 'av' &&
		!!item.bvid &&
		Number.isFinite(item.duration) &&
		(item.duration ?? 0) >= 60 &&
		(item.duration ?? 0) <= 720 &&
		!classifyVocalContent({ title: item.title, duration: item.duration })
			.isNoise
	)
}

export function classifyBilibiliVideo(detail: BilibiliVideoDetails) {
	return classifyVocalContent({
		title: detail.title,
		artistName: detail.owner.name,
		duration: detail.duration,
		tid: detail.tid,
		tid_v2: detail.tid_v2,
		tname: detail.tname_v2 ?? detail.tname,
	})
}

export function isBilibiliMusicVideo(detail: BilibiliVideoDetails): boolean {
	const classification = classifyBilibiliVideo(detail)

	return (
		!classification.isNoise &&
		(classification.scene !== 'other' ||
			[28, 29, 30, 31, 59, 130, 193, 194, 265, 267].includes(
				detail.tid ?? -1,
			) ||
			[2016, 2017, 2018, 2020, 2021, 2022, 2023, 2024, 2027].includes(
				detail.tid_v2 ?? -1,
			) ||
			/音乐|音楽|VOCALOID|MV/i.test(detail.tname_v2 ?? detail.tname ?? ''))
	)
}

export function scoreVVTrack(
	track: UnifiedTrack,
	scene: VVScene,
	profile: VVTasteProfile,
): number {
	let score = track.score

	if (scene !== 'all' && track.scene === scene) score += 100

	if (track.scene !== 'other') score += 25

	if (track.badges.includes('关注UP')) score += 15

	if (
		[...profile.topArtistNames].some(
			(name) => name.toLowerCase() === track.artistName.toLowerCase(),
		)
	)
		score += 35
	const tags = matchTasteTags(`${track.title} ${track.artistName}`)

	if (tags.some((tag) => profile.topTagIds.includes(tag))) score += 25

	return score
}

const mix = (items: UnifiedTrack[]) =>
	interleaveTracks(
		items.flatMap((track) => (track.source === 'bilibili' ? [track] : [])),
		items.flatMap((track) => (track.source === 'youtube' ? [track] : [])),
	)

/** Scene matches always precede fallbacks; source restrictions and noise rejection never relax. */
export function arrangeVVTracks(
	tracks: readonly UnifiedTrack[],
	scene: VVScene,
	sourceFilter: VVSourceFilter,
	profile: VVTasteProfile,
	minimum = 6,
): UnifiedTrack[] {
	const ranked = tracks
		.flatMap((track) => {
			if (sourceFilter !== 'all' && track.source !== sourceFilter) return []

			const classification = classifyVocalContent(
				track.youtubeSong ?? {
					title: track.title,
					artistName: track.artistName,
					duration: track.duration,
				},
			)

			if (classification.isNoise || track.score <= 0) return []

			return [{ track, score: scoreVVTrack(track, scene, profile) }]
		})
		.sort((a, b) => b.score - a.score)

	const focused: UnifiedTrack[] = []
	const fallback: UnifiedTrack[] = []

	for (const { track } of ranked) {
		if (scene === 'all' ? track.scene !== 'other' : track.scene === scene)
			focused.push(track)
		else fallback.push(track)
	}

	const result = mix(focused)

	if (result.length >= minimum) return result

	// Deduplicate with focused tracks first, then append only enough clean fallback songs.
	return interleaveTracks([...result, ...mix(fallback)], []).slice(
		0,
		Math.max(minimum, result.length),
	)
}

/** Keep collection shelves intact while song results use the unified list. */
export function collectionDiscoverShelves(
	shelves: readonly YouTubeShelf[],
): YouTubeShelf[] {
	return shelves.flatMap((shelf) => {
		const items = shelf.items.filter(
			(item) => item.kind === 'album' || item.kind === 'playlist',
		)

		return items.length ? [{ ...shelf, items }] : []
	})
}

function viewCount(track: UnifiedTrack): number {
	const text = track.viewCountText?.replaceAll(',', '') ?? ''
	const value = Number.parseFloat(text.match(/[\d.]+/)?.[0] ?? '0')

	if (/亿|億/.test(text)) return value * 100_000_000

	if (/B/i.test(text)) return value * 1_000_000_000

	if (/万|萬/.test(text)) return value * 10_000

	if (/M/i.test(text)) return value * 1_000_000

	if (/K|千/i.test(text)) return value * 1000

	return value
}

export function sortDiscoverYouTubeTracks(
	tracks: readonly UnifiedTrack[],
	order: 'totalrank' | 'click' | 'pubdate',
): UnifiedTrack[] {
	const result = [...tracks]

	if (order === 'pubdate')
		result.sort(
			(a, b) =>
				(b.youtubeSong?.publishedAtEstimate ?? 0) -
				(a.youtubeSong?.publishedAtEstimate ?? 0),
		)

	if (order === 'click') result.sort((a, b) => viewCount(b) - viewCount(a))

	return result
}

export function needsSceneRecall(
	tracks: readonly UnifiedTrack[],
	scene: VVScene,
	minimum = 6,
): boolean {
	const focused = tracks.filter(
		(item) =>
			item.score > 0 &&
			(scene === 'all' ? item.scene !== 'other' : item.scene === scene),
	)

	return interleaveTracks(focused, []).length < minimum
}

const NON_MAIN_SECTION =
	/历史|回顾|年前|往期|过去|翻调|副榜|新曲|pick|super\s*hit|op|ed/i

type MainRankEntry = WeeklyVocalRankItem & {
	rank: number
	detail: BilibiliVideoDetails
}

function validRankEntries(entries: WeeklyVocalRankItem[]): MainRankEntry[] {
	return entries.filter(
		(entry): entry is MainRankEntry =>
			entry.type === 'rank' &&
			!!entry.detail &&
			Number.isInteger(entry.rank) &&
			(entry.rank ?? 0) > 0,
	)
}

/** Never combine ranks from different sections, including historical champions. */
export function getWeeklyMainEntries(weekly?: WeeklyVocalRankResult) {
	const sections = weekly?.sections ?? []

	const eligible = sections.filter(
		(section) => !NON_MAIN_SECTION.test(section.title),
	)

	const section =
		sections.find((item) => item.title.trim() === '主榜') ??
		eligible.find((item) => /主榜|正榜|本期/.test(item.title)) ??
		eligible
			.map((item) => ({ item, entries: validRankEntries(item.entries) }))
			.filter(
				({ entries }) =>
					entries.some((entry) => entry.rank === 1) &&
					entries.some((entry) => entry.rank === 2),
			)
			.sort((a, b) => b.entries.length - a.entries.length)[0]?.item

	const ranks = new Set<number>()
	const videos = new Set<string>()
	const keys = new Set<string>()

	return validRankEntries(section?.entries ?? [])
		.sort((a, b) => a.rank - b.rank)
		.flatMap((entry) => {
			const track = toUnifiedBilibiliTrack(
				bilibiliTrackFromDetails(entry.detail),
				{ tid: 30 },
			)

			const bvid = entry.detail.bvid || entry.bvid

			if (
				ranks.has(entry.rank) ||
				videos.has(bvid) ||
				keys.has(track.uniqueKey)
			)
				return []
			ranks.add(entry.rank)
			videos.add(bvid)
			keys.add(track.uniqueKey)

			return [{ rank: entry.rank, track }]
		})
}

export function getWeeklyTracks(weekly?: WeeklyVocalRankResult) {
	return getWeeklyMainEntries(weekly).map((entry) => entry.track)
}

function secureBilibiliImage(url: string): string {
	return url.startsWith('//') ? `https:${url}` : url
}

function bilibiliTrackFromDetails(video: BilibiliVideoDetails): BilibiliTrack {
	const isMultiPage = (video.pages?.length ?? 0) > 1

	return {
		uniqueKey: isMultiPage
			? `bilibili::${video.bvid}::${video.cid}`
			: `bilibili::${video.bvid}`,
		title: video.title,
		artist: {
			name: video.owner.name,
			remoteId: String(video.owner.mid),
			avatarUrl: secureBilibiliImage(video.owner.face),
		},
		coverUrl: secureBilibiliImage(video.pic),
		duration: video.duration,
		bilibiliMetadata: {
			bvid: video.bvid,
			cid: video.cid,
			isMultiPage,
			videoIsValid: true,
		},
	}
}

export interface WeeklyRankComment {
	content: {
		message: string
		jump_url?: Readonly<Record<string, { title?: string } | undefined>>
	}
}

const SECTION_RE = /^【(.+?)】$/
const RANK_LINE_RE = /^(\d+)\s+(BV[0-9A-Za-z]+)/
const OP_ED_LINE_RE = /^(OP|ED)[:：]\s*(BV[0-9A-Za-z]+)/i
const SUPER_HIT_LINE_RE = /^SH\s+(BV[0-9A-Za-z]+)(?:\s+(.+))?$/i

const createSection = (sections: WeeklyVocalRankSection[], title: string) => {
	let section = sections.find((item) => item.title === title)

	if (!section) {
		section = { title, entries: [] }
		sections.push(section)
	}

	return section
}

const orderSections = (sections: WeeklyVocalRankSection[]) => {
	const opEntries: WeeklyVocalRankItem[] = []
	const superHitSections: WeeklyVocalRankSection[] = []
	const middleSections: WeeklyVocalRankSection[] = []
	const edEntries: WeeklyVocalRankItem[] = []

	for (const section of sections) {
		if (section.title === 'Super Hit') {
			superHitSections.push(section)
		} else if (section.title === 'OP/ED') {
			for (const entry of section.entries) {
				if (entry.type === 'op') opEntries.push({ ...entry, section: 'OP' })

				if (entry.type === 'ed') edEntries.push({ ...entry, section: 'ED' })
			}
		} else {
			middleSections.push(section)
		}
	}

	return [
		...(opEntries.length > 0 ? [{ title: 'OP', entries: opEntries }] : []),
		...superHitSections,
		...middleSections,
		...(edEntries.length > 0 ? [{ title: 'ED', entries: edEntries }] : []),
	]
}

export const parseWeeklyRankComment = (
	reply: WeeklyRankComment,
): WeeklyVocalRankSection[] => {
	const sections: WeeklyVocalRankSection[] = []
	let currentSection: WeeklyVocalRankSection | undefined
	let entryIndex = 0

	for (const rawLine of reply.content.message.split(/\r?\n/)) {
		const line = rawLine.trim()

		if (!line) continue

		const sectionMatch = line.match(SECTION_RE)

		if (sectionMatch?.[1]) {
			currentSection = createSection(sections, sectionMatch[1])
			continue
		}

		if (!currentSection) continue

		const superHitMatch = line.match(SUPER_HIT_LINE_RE)
		const opEdMatch = line.match(OP_ED_LINE_RE)
		const rankMatch = line.match(RANK_LINE_RE)
		let type: WeeklyVocalRankItemType | undefined
		let label: string | undefined
		let bvid: string | undefined
		let rank: number | undefined

		if (currentSection.title === 'Super Hit' && superHitMatch?.[1]) {
			type = 'super-hit'
			label = 'SH'
			bvid = superHitMatch[1]
		} else if (opEdMatch?.[1] && opEdMatch[2]) {
			label = opEdMatch[1].toUpperCase()
			type = label === 'OP' ? 'op' : 'ed'
			bvid = opEdMatch[2]
		} else if (rankMatch?.[1] && rankMatch[2]) {
			rank = Number(rankMatch[1])
			label = String(rank)
			type = 'rank'
			bvid = rankMatch[2]
		}

		if (!type || !label || !bvid) continue
		const jump = reply.content.jump_url?.[bvid]
		currentSection.entries.push({
			id: `${currentSection.title}-${entryIndex++}-${label}-${bvid}`,
			section: currentSection.title,
			type,
			label,
			rank,
			bvid,
			title: jump?.title?.trim() || bvid,
		})
	}

	return orderSections(sections.filter((section) => section.entries.length > 0))
}
