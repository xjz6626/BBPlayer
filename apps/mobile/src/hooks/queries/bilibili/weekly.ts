import useAppStore from '@/hooks/stores/useAppStore'
import { useTracedQuery } from '@/hooks/utils/useTracedQuery'
import { getLatestWeeklyVocalRank } from '@/lib/services/weeklyVocalRank'

export const weeklyVocalRankQueryKey = [
	'bilibili',
	'weekly-vocal-rank',
] as const

export const useWeeklyVocalRank = () => {
	const hasCookie = useAppStore((state) => state.hasBilibiliCookie())

	return useTracedQuery({
		span: { name: 'bilibili.weekly.request' },
		queryKey: weeklyVocalRankQueryKey,
		queryFn: ({ signal }) => getLatestWeeklyVocalRank({ signal }),
		enabled: hasCookie,
		staleTime: 30 * 60 * 1000,
	})
}
