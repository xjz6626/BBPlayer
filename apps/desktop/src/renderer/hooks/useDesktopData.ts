import type { RadioQueueLength } from '@bbplayer/vv-core'
import {
	queryOptions,
	useIsMutating,
	useMutation,
	useQueryClient,
} from '@tanstack/react-query'

import { playerStore } from '@/stores/usePlayerStore'
import { errorMessage } from '@/utils/format'

export const settingsQuery = queryOptions({
	queryKey: ['settings'],
	queryFn: () => window.vvplayer.settings.get(),
	staleTime: Infinity,
})

export const authQuery = queryOptions({
	queryKey: ['auth'],
	queryFn: () => window.vvplayer.auth.getState(),
	staleTime: Infinity,
})

export function useRadioQueueLength() {
	const queryClient = useQueryClient()
	const mutationKey = ['radio-queue-length']
	const isPending = useIsMutating({ mutationKey }) > 0

	const { mutate } = useMutation({
		mutationKey,
		mutationFn: (radioQueueLength: RadioQueueLength) =>
			window.vvplayer.settings.update({ radioQueueLength }),
		onSuccess: ({ radioQueueLength }) => {
			queryClient.setQueryData(
				settingsQuery.queryKey,
				(current) => current && { ...current, radioQueueLength },
			)
		},
		onError: (error) =>
			playerStore
				.getState()
				.pushToast('设置保存失败 · ' + errorMessage(error), 'error'),
	})

	return { mutate, isPending }
}
