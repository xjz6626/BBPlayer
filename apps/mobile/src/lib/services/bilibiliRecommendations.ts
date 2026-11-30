import { bilibiliApi } from '@/lib/api/bilibili/api'
import type {
	BilibiliRecommendationItem,
	BilibiliVideoDetails,
} from '@/types/apis/bilibili'
import { returnOrThrowAsync } from '@/utils/neverthrow-utils'

const SONG_ZONE_IDS = new Set([28, 29, 30, 31, 59, 130, 193, 194, 265, 267])

// 新分区编号来自 https://www.bilibili.com/c/music/，与旧 tid 分开判断。
const SONG_ZONE_V2_IDS = new Set([
	2016, 2017, 2018, 2020, 2021, 2022, 2023, 2024, 2027,
])

const SONG_ZONE_NAMES = new Set([
	'原创音乐',
	'翻唱',
	'VOCALOID·UTAU',
	'VOCALOID',
	'电音',
	'演奏',
	'MV',
	'音乐现场',
	'音乐综合',
	'AI音乐',
	'电台',
	'电台·歌单',
])

export const MUSIC_RECOMMENDATION_FILTER_VERSION = 2

const DETAIL_CONCURRENCY = 6

export interface BilibiliMusicRecommendation {
	detail: BilibiliVideoDetails
	badges: string[]
}

const getVideoZone = (video: BilibiliVideoDetails) => {
	if (video.tid_v2 !== undefined || video.tname_v2?.trim()) {
		return { id: video.tid_v2, name: video.tname_v2?.trim(), isV2: true }
	}

	return { id: video.tid, name: video.tname?.trim(), isV2: false }
}

const isSongVideo = (video: BilibiliVideoDetails) => {
	const { id, name, isV2 } = getVideoZone(video)
	const allowedIds = isV2 ? SONG_ZONE_V2_IDS : SONG_ZONE_IDS

	if (id !== undefined && !allowedIds.has(id)) return false

	if (name) return SONG_ZONE_NAMES.has(name)

	return id !== undefined && allowedIds.has(id)
}

const getBadges = (
	source: BilibiliRecommendationItem | undefined,
	detail: BilibiliVideoDetails,
) => {
	const badges: string[] = []
	const { id, name, isV2 } = getVideoZone(detail)

	if (source?.is_followed === 1) badges.push('关注UP')

	if (
		id === (isV2 ? 2022 : 30) ||
		name === 'VOCALOID' ||
		name === 'VOCALOID·UTAU'
	) {
		badges.push('V·U')
	}

	return badges
}

export const getBilibiliMusicRecommendations = async ({
	freshIndex,
	pageSize = 20,
	signal,
}: {
	freshIndex: number
	pageSize?: number
	signal?: AbortSignal
}): Promise<BilibiliMusicRecommendation[]> => {
	const feed = await returnOrThrowAsync(
		bilibiliApi.getRecommendationFeed({ freshIndex, pageSize, signal }),
	)

	const candidates = feed.item.filter(
		(item): item is BilibiliRecommendationItem & { bvid: string } =>
			item.goto === 'av' && !!item.bvid,
	)

	const sourceByBvid = new Map(candidates.map((item) => [item.bvid, item]))
	const details: BilibiliVideoDetails[] = []

	for (let index = 0; index < candidates.length; index += DETAIL_CONCURRENCY) {
		const batch = candidates.slice(index, index + DETAIL_CONCURRENCY)

		const results = await Promise.allSettled(
			batch.map((item) =>
				returnOrThrowAsync(
					bilibiliApi.getVideoDetails({ bvid: item.bvid, signal }),
				),
			),
		)

		for (const result of results) {
			if (result.status === 'fulfilled') details.push(result.value)
		}
	}

	return details.flatMap((detail) =>
		isSongVideo(detail)
			? [{ detail, badges: getBadges(sourceByBvid.get(detail.bvid), detail) }]
			: [],
	)
}
