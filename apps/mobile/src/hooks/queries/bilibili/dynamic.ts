import {
	getBilibiliRelationAccount,
	useBilibiliRelationAccount,
} from '@/hooks/queries/bilibili/relations'
import useAppStore from '@/hooks/stores/useAppStore'
import {
	useTracedInfiniteQuery,
	useTracedQuery,
} from '@/hooks/utils/useTracedQuery'
import { bilibiliApi } from '@/lib/api/bilibili/api'
import { queryClient } from '@/lib/config/queryClient'
import type { BilibiliDynamicFeedUpdate } from '@/types/apis/bilibili'
import { returnOrThrowAsync } from '@/utils/neverthrow-utils'

const UPDATE_INTERVAL = 5 * 60 * 1000

export const dynamicFeedQueryKeys = {
	all: ['bilibili', 'dynamicFeed'] as const,
	account: (account: string | null) =>
		[...dynamicFeedQueryKeys.all, account] as const,
	feed: (account: string | null, hostMid?: number) =>
		[
			...dynamicFeedQueryKeys.account(account),
			'feed',
			hostMid ?? 'all',
		] as const,
	followings: (account: string | null, mid: number) =>
		[...dynamicFeedQueryKeys.account(account), 'followings', mid] as const,
	update: (account: string | null) =>
		[...dynamicFeedQueryKeys.account(account), 'update'] as const,
}

export const useBilibiliDynamicFeed = (hostMid?: number, enabled = true) => {
	const account = useBilibiliRelationAccount()
	const hasCookie = useAppStore((state) => state.hasBilibiliCookie())

	return useTracedInfiniteQuery({
		span: { name: 'bilibili.dynamic.feed' },
		queryKey: dynamicFeedQueryKeys.feed(account, hostMid),
		queryFn: ({ pageParam, signal }) =>
			returnOrThrowAsync(
				bilibiliApi.getDynamicFeed({
					offset: pageParam || undefined,
					hostMid,
					signal,
				}),
			),
		initialPageParam: '',
		getNextPageParam: (lastPage, _pages, _param, params) =>
			lastPage.has_more && lastPage.offset && !params.includes(lastPage.offset)
				? lastPage.offset
				: undefined,
		enabled: hasCookie && enabled,
		staleTime: 60 * 1000,
	})
}

export const useBilibiliFollowings = (mid?: number) => {
	const account = useBilibiliRelationAccount()
	const hasCookie = useAppStore((state) => state.hasBilibiliCookie())

	return useTracedInfiniteQuery({
		span: { name: 'bilibili.dynamic.followings' },
		queryKey: dynamicFeedQueryKeys.followings(account, mid ?? 0),
		queryFn: ({ pageParam, signal }) =>
			returnOrThrowAsync(
				bilibiliApi.getFollowingUsers({
					mid: mid!,
					page: pageParam,
					signal,
				}),
			),
		initialPageParam: 1,
		getNextPageParam: (lastPage, allPages, lastPageParam) => {
			const loaded = allPages.reduce(
				(total, page) => total + (page.list?.length ?? 0),
				0,
			)

			return loaded < lastPage.total ? lastPageParam + 1 : undefined
		},
		enabled: hasCookie && !!mid,
		staleTime: 5 * 60 * 1000,
	})
}

export const useBilibiliDynamicFeedUpdate = () => {
	const account = useBilibiliRelationAccount()
	const hasCookie = useAppStore((state) => state.hasBilibiliCookie())

	return useTracedQuery({
		span: { name: 'bilibili.dynamic.update' },
		queryKey: dynamicFeedQueryKeys.update(account),
		queryFn: async ({ signal }) => {
			const result = await bilibiliApi.getDynamicFeedUpdate({ signal })

			return result.isOk() ? result.value : { update_num: 0 }
		},
		enabled: hasCookie,
		staleTime: UPDATE_INTERVAL,
		refetchInterval: UPDATE_INTERVAL,
		refetchIntervalInBackground: false,
	})
}

export const dismissBilibiliDynamicFeedUpdate = () => {
	const account = getBilibiliRelationAccount(
		useAppStore.getState().bilibiliCookie,
	)

	queryClient.setQueryData<BilibiliDynamicFeedUpdate>(
		dynamicFeedQueryKeys.update(account),
		(previous) => ({ ...previous, update_num: 0 }),
	)
}
