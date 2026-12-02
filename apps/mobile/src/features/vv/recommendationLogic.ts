import { VV_DISCOVER_TAGS } from '@/features/vv/catalog'
import {
	classifyVocalContent,
	interleaveTracks,
} from '@/features/vv/classifier'
import type { LocalTasteProfile } from '@/features/vv/tasteProfile'
import type {
	MusicSourceFilter,
	UnifiedMusicTrack,
	VVScene,
} from '@/features/vv/types'
import type { YouTubeShelf } from '@/features/youtube/types'
import type {
	BilibiliRecommendationItem,
	BilibiliVideoDetails,
} from '@/types/apis/bilibili'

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
	track: UnifiedMusicTrack,
	scene: VVScene,
	profile: LocalTasteProfile,
): number {
	let score = track.score

	if (scene !== 'all' && track.scene === scene) score += 100

	if (track.scene !== 'other') score += 25

	if (track.badges.includes('关注UP')) score += 15

	if (
		Array.from(profile.topArtistNames).some(
			(name) => name.toLowerCase() === track.artistName.toLowerCase(),
		)
	)
		score += 35
	const tags = matchTasteTags(`${track.title} ${track.artistName}`)

	if (tags.some((tag) => profile.topTagIds.includes(tag))) score += 25

	return score
}

const mix = (items: UnifiedMusicTrack[]) =>
	interleaveTracks(
		items.flatMap((track) => (track.source === 'bilibili' ? [track] : [])),
		items.flatMap((track) => (track.source === 'youtube' ? [track] : [])),
	)

/** Scene matches always precede fallbacks; source restrictions and noise rejection never relax. */
export function arrangeVVTracks(
	tracks: readonly UnifiedMusicTrack[],
	scene: VVScene,
	sourceFilter: MusicSourceFilter,
	profile: LocalTasteProfile,
	minimum = 6,
): UnifiedMusicTrack[] {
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

	const focused: UnifiedMusicTrack[] = []
	const fallback: UnifiedMusicTrack[] = []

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

function viewCount(track: UnifiedMusicTrack): number {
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
	tracks: readonly UnifiedMusicTrack[],
	order: 'totalrank' | 'click' | 'pubdate',
): UnifiedMusicTrack[] {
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
	tracks: readonly UnifiedMusicTrack[],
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
