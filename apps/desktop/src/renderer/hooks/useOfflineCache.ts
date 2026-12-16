import type { UnifiedTrack } from '@bbplayer/vv-core'
import type { CachedAudioItem } from '@shared/ipc'
import {
	queryOptions,
	useMutation,
	useQuery,
	useQueryClient,
} from '@tanstack/react-query'

import { playerStore } from '@/stores/usePlayerStore'
import { errorMessage } from '@/utils/format'

export const offlineCacheQuery = queryOptions({
	queryKey: ['offline-cache'],
	queryFn: () => window.vvplayer.cache.list(),
})

function selectCachedKeys(data: { items: CachedAudioItem[] }) {
	return new Set(data.items.map(({ uniqueKey }) => uniqueKey))
}

export function useCachedKeys() {
	return useQuery({ ...offlineCacheQuery, select: selectCachedKeys }).data
}

export function useDownloadTrack() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: (track: UnifiedTrack) =>
			window.vvplayer.cache.downloadTrack(track),
		onSuccess: async (item) => {
			await queryClient.cancelQueries({ queryKey: offlineCacheQuery.queryKey })
			queryClient.setQueryData(offlineCacheQuery.queryKey, (current) => {
				if (
					!current ||
					current.items.some(({ uniqueKey }) => uniqueKey === item.uniqueKey)
				)
					return current

				return {
					...current,
					items: [item, ...current.items],
					totalBytes: current.totalBytes + item.sizeBytes,
				}
			})
		},
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: offlineCacheQuery.queryKey }),
		onError: (error) =>
			playerStore
				.getState()
				.pushToast('缓存失败 · ' + errorMessage(error), 'error'),
	})
}

export function useDownloadTracks() {
	const queryClient = useQueryClient()

	return useMutation({
		mutationFn: (tracks: UnifiedTrack[]) =>
			window.vvplayer.cache.downloadTracks(tracks),
		onSuccess: ({ succeeded, skipped, failed }) => {
			const summary = `已缓存 ${succeeded} 首 · 跳过 ${skipped} 首 · 失败 ${failed.length} 首`
			playerStore
				.getState()
				.pushToast(
					failed[0]
						? `${summary} · ${failed[0].title}：${failed[0].error}`
						: summary,
					failed.length ? 'error' : 'success',
				)
		},
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: offlineCacheQuery.queryKey }),
		onError: (error) =>
			playerStore
				.getState()
				.pushToast('缓存失败 · ' + errorMessage(error), 'error'),
	})
}
