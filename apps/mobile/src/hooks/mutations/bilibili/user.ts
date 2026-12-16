import { invalidateBilibiliFollowingQueries } from '@/hooks/mutations/bilibili/relations'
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

export const useModifyUserRelation = () =>
	useTracedMutation({
		span: { name: 'bilibili.user.request' },
		mutationFn: ({ mid, follow }: { mid: number; follow: boolean }) =>
			returnOrThrowAsync(
				bilibiliApi.modifyUserRelation({ mid, follow }).map(() => true),
			),
		onMutate: async ({ mid, follow }, context) => {
			const account = getBilibiliRelationAccount(
				useAppStore.getState().bilibiliCookie,
			)

			const queryKey = relationQueryKeys.relation(account, mid)
			await context.client.cancelQueries({ queryKey })

			const previous =
				context.client.getQueryData<BilibiliUserRelation>(queryKey)

			context.client.setQueryData<BilibiliUserRelation>(queryKey, {
				mid,
				attribute: follow ? (previous?.attribute === 6 ? 6 : 2) : 0,
			})

			return { previous, account, queryKey }
		},
		onSuccess: (_data, { follow }) => {
			toast.success(follow ? '关注成功' : '已取消关注')
		},
		onError: async (error, { follow }, onMutateResult, context) => {
			if (onMutateResult) {
				if (onMutateResult.previous) {
					context.client.setQueryData(
						onMutateResult.queryKey,
						onMutateResult.previous,
					)
				} else {
					await context.client.resetQueries({
						queryKey: onMutateResult.queryKey,
						exact: true,
					})
				}
			}

			toastAndLogError(
				follow ? '关注失败' : '取消关注失败',
				error,
				'Mutation.Bilibili.User',
			)
		},
		onSettled: async (_data, _error, { mid }, _result, context) => {
			if (_result)
				await invalidateBilibiliFollowingQueries(
					context.client,
					_result.account,
					mid,
				)
		},
	})
