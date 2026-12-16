import type { RadioQueueLength, UnifiedTrack } from '@bbplayer/vv-core'
import type { RoamingRequest, SmartFavoriteResult } from '@shared/ipc'
import { useMutation } from '@tanstack/react-query'

import { playerStore } from '@/stores/usePlayerStore'
import { errorMessage } from '@/utils/format'

export function favoriteSummary({
	bilibili,
	youtube,
	duplicateCount,
	failedCount,
}: SmartFavoriteResult) {
	const folder = bilibili.folderTitle ? '「' + bilibili.folderTitle + '」' : ''

	return [
		'B 站默认收藏夹' + folder + ' ' + bilibili.addedCount,
		'YTM vocaloid ' + youtube.vocaloidAdded,
		'anime ' + youtube.animeAdded,
		'喜欢 ' + youtube.likedAdded,
		'跳过 ' + duplicateCount,
		'失败 ' + failedCount,
	].join(' · ')
}

export function useSmartFavorite() {
	return useMutation({
		mutationFn: (tracks: UnifiedTrack[]) =>
			window.vvplayer.favorite.favoriteTracksSmart(tracks),
		onSuccess: (result) =>
			playerStore
				.getState()
				.pushToast(
					favoriteSummary(result),
					result.failedCount ? 'error' : 'success',
				),
		onError: (error) =>
			playerStore
				.getState()
				.pushToast('收藏失败 · ' + errorMessage(error), 'error'),
	})
}

export function useRadioActions(queueLength: RadioQueueLength) {
	const roaming = useMutation({
		mutationFn: (request: RoamingRequest) =>
			window.vvplayer.radio.startRoaming(request),
		onSuccess: (tracks) => {
			const { playQueue, pushToast } = playerStore.getState()

			if (!tracks.length) {
				pushToast('当前筛选条件下没有找到漫游歌曲')

				return
			}

			playQueue(tracks, 'roaming')
			pushToast('VV 漫游已开始 · ' + tracks.length + ' 首歌曲', 'success')
		},
		onError: (error) =>
			playerStore
				.getState()
				.pushToast('漫游启动失败 · ' + errorMessage(error), 'error'),
	})

	const similar = useMutation({
		mutationFn: (track: UnifiedTrack) =>
			window.vvplayer.radio.startSimilarRadio({ track, queueLength }),
		onSuccess: (tracks) => {
			const { playQueue, pushToast } = playerStore.getState()

			if (!tracks.length) {
				pushToast('没有找到相似歌曲')

				return
			}

			playQueue(tracks, 'similar')
			pushToast('相似电台已开始 · ' + tracks.length + ' 首歌曲', 'success')
		},
		onError: (error) =>
			playerStore
				.getState()
				.pushToast('相似电台启动失败 · ' + errorMessage(error), 'error'),
	})

	return {
		roaming,
		similar,
		isStartingRadio: roaming.isPending || similar.isPending,
	}
}
