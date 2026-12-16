import { type QueryClient, useQueryClient } from '@tanstack/react-query'

import { dynamicFeedQueryKeys } from '@/hooks/queries/bilibili/dynamic'
import {
	getBilibiliRelationAccount,
	relationQueryKeys,
} from '@/hooks/queries/bilibili/relations'
import useAppStore from '@/hooks/stores/useAppStore'
import { useTracedMutation } from '@/hooks/utils/useTracedQuery'
import { bilibiliApi } from '@/lib/api/bilibili/api'
import type { BilibiliUserRelation } from '@/types/apis/bilibili'
import { toastAndLogError } from '@/utils/error-handling'
import { returnOrThrowAsync } from '@/utils/neverthrow-utils'
import toast from '@/utils/toast'

export const invalidateBilibiliFollowingQueries = (
	queryClient: QueryClient,
	account: string | null,
	mid: number,
) =>
	Promise.all([
		queryClient.invalidateQueries({
			queryKey: relationQueryKeys.relation(account, mid),
		}),
		queryClient.invalidateQueries({
			queryKey: relationQueryKeys.followings(account),
		}),
		queryClient.invalidateQueries({
			queryKey: dynamicFeedQueryKeys.account(account),
		}),
	])

export const useSetUserFollowing = (mid: number) => {
	const queryClient = useQueryClient()

	return useTracedMutation({
		span: { name: 'bilibili.relation.set_following' },
		mutationFn: (following: boolean, { span }) =>
			returnOrThrowAsync(
				bilibiliApi.withTrace(span).setUserFollowing({ mid, following }),
			),
		onMutate: () => ({
			account: getBilibiliRelationAccount(
				useAppStore.getState().bilibiliCookie,
			),
			mid,
		}),
		onSuccess: async (_, following, result) => {
			if (!result) return
			const { account, mid: targetMid } = result
			const queryKey = relationQueryKeys.relation(account, targetMid)
			await queryClient.cancelQueries({ queryKey })
			queryClient.setQueryData<BilibiliUserRelation>(queryKey, (previous) => ({
				mid: targetMid,
				attribute: following ? (previous?.attribute === 6 ? 6 : 2) : 0,
			}))
			toast.success(following ? '已关注' : '已取消关注')
			await invalidateBilibiliFollowingQueries(queryClient, account, targetMid)
		},
		onError: (error) =>
			toastAndLogError('修改关注状态失败', error, 'Bilibili.Relations'),
	})
}
