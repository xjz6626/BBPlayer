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

export const useBilibiliMusicRecommendations = () => {
	const hasCookie = useAppStore((state) => state.hasBilibiliCookie())

	return useTracedInfiniteQuery({
		span: { name: 'bilibili.recommendation.request' },
		queryKey: recommendationQueryKeys.music(),
		queryFn: ({ pageParam, signal }) =>
			getBilibiliMusicRecommendations({ freshIndex: pageParam, signal }),
		initialPageParam: 1,
		getNextPageParam: (_lastPage, _allPages, lastPageParam) =>
			lastPageParam + 1,
		enabled: hasCookie,
		staleTime: 5 * 60 * 1000,
	})
}
