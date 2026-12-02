import {
	classifyBilibiliVideo,
	isBilibiliFeedCandidate,
	isBilibiliMusicVideo,
} from '@/features/vv/recommendationLogic'
import useAppStore from '@/hooks/stores/useAppStore'
import { bilibiliApi } from '@/lib/api/bilibili/api'
import type {
	BilibiliRecommendationItem,
	BilibiliVideoDetails,
} from '@/types/apis/bilibili'
import { returnOrThrowAsync } from '@/utils/neverthrow-utils'

export const MUSIC_RECOMMENDATION_FILTER_VERSION = 3
const DETAIL_CONCURRENCY = 6

export interface BilibiliMusicRecommendation {
	detail: BilibiliVideoDetails
	badges: string[]
}

async function getPersonalRecommendations(
	freshIndex: number,
	pageSize: number,
	signal?: AbortSignal,
): Promise<BilibiliMusicRecommendation[]> {
	const feed = await returnOrThrowAsync(
		bilibiliApi.getRecommendationFeed({ freshIndex, pageSize, signal }),
	)

	const candidates = feed.item.filter(isBilibiliFeedCandidate)
	const sourceByBvid = new Map<string, BilibiliRecommendationItem>()

	for (const item of candidates) sourceByBvid.set(item.bvid, item)
	const unique = Array.from(sourceByBvid.keys())
	const details: BilibiliVideoDetails[] = []

	for (let index = 0; index < unique.length; index += DETAIL_CONCURRENCY) {
		signal?.throwIfAborted()

		const results = await Promise.allSettled(
			unique
				.slice(index, index + DETAIL_CONCURRENCY)
				.map((bvid) =>
					returnOrThrowAsync(bilibiliApi.getVideoDetails({ bvid, signal })),
				),
		)

		for (const result of results)
			if (result.status === 'fulfilled') details.push(result.value)
	}

	return details.map((detail) => ({
		detail,
		badges: sourceByBvid.get(detail.bvid)?.is_followed === 1 ? ['关注UP'] : [],
	}))
}

export async function getBilibiliMusicRecommendations({
	freshIndex,
	pageSize = 20,
	signal,
}: {
	freshIndex: number
	pageSize?: number
	signal?: AbortSignal
}): Promise<BilibiliMusicRecommendation[]> {
	const loggedIn = useAppStore.getState().hasBilibiliCookie()
	const requests: Promise<BilibiliMusicRecommendation[]>[] = []

	const region = () =>
		returnOrThrowAsync(
			bilibiliApi.getRegionDynamicVideos({
				rid: 30,
				ps: pageSize,
				pn: freshIndex,
				signal,
			}),
		).then((details) =>
			details.map((detail) => ({ detail, badges: ['V·U', '新曲'] })),
		)

	if (freshIndex === 1) {
		requests.push(
			returnOrThrowAsync(
				bilibiliApi.getPopularVideos({ partition: '30', signal }),
			).then((details) =>
				details.map((detail) => ({ detail, badges: ['V·U', '热门'] })),
			),
			region(),
		)
	}

	if (loggedIn)
		requests.push(getPersonalRecommendations(freshIndex, pageSize, signal))
	else if (freshIndex > 1) requests.push(region())
	const results = await Promise.allSettled(requests)
	signal?.throwIfAborted()
	const unique = new Map<string, BilibiliMusicRecommendation>()

	const add = (items: BilibiliMusicRecommendation[]) => {
		for (const item of items) {
			if (!isBilibiliMusicVideo(item.detail)) continue
			const classification = classifyBilibiliVideo(item.detail)
			const existing = unique.get(item.detail.bvid)
			unique.set(item.detail.bvid, {
				detail: item.detail,
				badges: Array.from(
					new Set([
						...(existing?.badges ?? []),
						...item.badges,
						...classification.badges,
						...(classification.score >= 75 &&
						(item.detail.tid === 30 || item.detail.tid_v2 === 2022)
							? ['V·U']
							: []),
					]),
				),
			})
		}
	}

	for (const result of results)
		if (result.status === 'fulfilled') add(result.value)

	if (freshIndex > 1 && loggedIn && unique.size < 6) {
		const refill = await Promise.allSettled([region()])
		signal?.throwIfAborted()
		results.push(...refill)

		if (refill[0].status === 'fulfilled') add(refill[0].value)
	}

	if (
		results.length > 0 &&
		results.every((result) => result.status === 'rejected') &&
		unique.size === 0
	)
		throw new Error('Bilibili 推荐暂时不可用，请重试')

	return Array.from(unique.values()).sort(
		(a, b) =>
			classifyBilibiliVideo(b.detail).score -
			classifyBilibiliVideo(a.detail).score,
	)
}
