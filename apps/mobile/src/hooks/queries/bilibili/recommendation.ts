import useAppStore from '@/hooks/stores/useAppStore'
import { useTracedInfiniteQuery } from '@/hooks/utils/useTracedQuery'
import {
	getBilibiliMusicRecommendations,
	MUSIC_RECOMMENDATION_FILTER_VERSION,
} from '@/lib/services/bilibiliRecommendations'

export const recommendationQueryKeys = {
	all: ['bilibili', 'recommendation'] as const,
	music: () =>
		[
			...recommendationQueryKeys.all,
			'music',
			MUSIC_RECOMMENDATION_FILTER_VERSION,
		] as const,
}

export const useBilibiliMusicRecommendations = (enabled = true) => {
	const identity = useAppStore((state) =>
		state.hasBilibiliCookie()
			? (state.bilibiliUserInfo?.mid ?? 'member')
			: 'guest',
	)

	return useTracedInfiniteQuery({
		span: { name: 'bilibili.recommendation.request' },
		queryKey: [...recommendationQueryKeys.music(), identity],
		queryFn: ({ pageParam, signal }) =>
			getBilibiliMusicRecommendations({ freshIndex: pageParam, signal }),
		initialPageParam: 1,
		getNextPageParam: (lastPage, pages, lastPageParam) => {
			const seen = new Set(
				pages
					.slice(0, -1)
					.flatMap((page) => page.map((item) => item.detail.bvid)),
			)

			return lastPage.some((item) => !seen.has(item.detail.bvid))
				? lastPageParam + 1
				: undefined
		},
		enabled,
		staleTime: 5 * 60 * 1000,
	})
}
