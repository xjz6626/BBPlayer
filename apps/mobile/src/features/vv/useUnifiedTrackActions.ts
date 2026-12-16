import { useQueryClient } from '@tanstack/react-query'
import { router } from 'expo-router'
import { useState } from 'react'
import { Linking, Platform } from 'react-native'

import type { TrackMenuItem } from '@/features/playlist/remote/components/PlaylistItem'
import { getPlayerArtistTarget } from '@/features/vv/playerTargets'
import { startTrackRadio } from '@/features/vv/radio'
import { persistUnifiedTrack } from '@/features/vv/trackPersistence'
import type { UnifiedMusicTrack } from '@/features/vv/types'
import {
	getYouTubeAccount,
	likeYouTubeSong,
	youtubeAccountKey,
} from '@/features/youtube/api'
import { updateYouTubeFavoriteCache } from '@/features/youtube/favoriteCache'
import { favoriteListQueryKeys } from '@/hooks/queries/bilibili/favorite'
import useAppStore from '@/hooks/stores/useAppStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { useTracedMutation, useTracedQuery } from '@/hooks/utils/useTracedQuery'
import { bilibiliApi } from '@/lib/api/bilibili/api'
import { toastAndLogError } from '@/utils/error-handling'
import { returnOrThrowAsync } from '@/utils/neverthrow-utils'
import { addToQueue } from '@/utils/player'
import toast from '@/utils/toast'

export interface UnifiedTrackActionOptions {
	onStartRadio?: (item: UnifiedMusicTrack) => void | Promise<void>
	onAddToYouTubePlaylist?: (item: UnifiedMusicTrack) => void | Promise<void>
}

type TrackAction =
	| 'play'
	| 'next'
	| 'enqueue'
	| 'localPlaylist'
	| 'favorite'
	| 'radio'
	| 'youtubePlaylist'
	| 'detail'

export { persistUnifiedTrack } from '@/features/vv/trackPersistence'

function openArtist(item: UnifiedMusicTrack) {
	const target = getPlayerArtistTarget({
		source: item.source,
		artist: { name: item.artistName, remoteId: item.artistId },
	})

	if (target) router.push(target)
}

export function useUnifiedTrackActions(
	options: UnifiedTrackActionOptions = {},
) {
	const queryClient = useQueryClient()
	const openModal = useModalStore((state) => state.open)

	const onAddToYouTubePlaylist =
		options.onAddToYouTubePlaylist ??
		(Platform.OS === 'android'
			? (item: UnifiedMusicTrack) => {
					if (!item.youtubeSong) throw new Error('曲目缺少 YouTube 元数据')
					openModal('AddSongToYouTubePlaylist', { song: item.youtubeSong })
				}
			: undefined)

	const userMid = useAppStore((state) => state.bilibiliUserInfo?.mid)

	const { data: account } = useTracedQuery({
		span: { name: 'youtube.account.local_profile' },
		queryKey: youtubeAccountKey,
		queryFn: getYouTubeAccount,
		staleTime: Infinity,
		retry: false,
		meta: { silent: true },
	})

	const [remoteLikes, setRemoteLikes] = useState(new Map<string, boolean>())

	const favoriteKey = (item: UnifiedMusicTrack) =>
		`${item.source === 'youtube' ? (account?.revision ?? 'guest') : (userMid ?? 'guest')}:${item.uniqueKey}`

	const isRemoteFavorite = (item: UnifiedMusicTrack) =>
		remoteLikes.get(favoriteKey(item)) ??
		item.youtubeSong?.likeStatus === 'LIKE'

	const mutation = useTracedMutation({
		span: { name: 'vv.track.action' },
		mutationFn: async ({
			item,
			action,
		}: {
			item: UnifiedMusicTrack
			action: TrackAction
		}) => {
			if (action === 'favorite') {
				let liked = !isRemoteFavorite(item)
				let stateKey = favoriteKey(item)

				if (item.source === 'youtube') {
					if (!item.youtubeSong) throw new Error('曲目缺少 YouTube 元数据')

					const activeAccount = await getYouTubeAccount()

					if (!activeAccount) throw new Error('请先连接 YouTube Music 账号')
					stateKey = `${activeAccount.revision}:${item.uniqueKey}`
					liked = !(
						remoteLikes.get(stateKey) ?? item.youtubeSong.likeStatus === 'LIKE'
					)
					await likeYouTubeSong(item.youtubeSong, liked)
					updateYouTubeFavoriteCache(
						queryClient,
						activeAccount.revision,
						item.youtubeSong,
						liked,
					)
				} else {
					const activeMid = useAppStore.getState().bilibiliUserInfo?.mid
					const bvid = item.bilibiliTrack?.bilibiliMetadata.bvid

					if (!activeMid || !useAppStore.getState().hasBilibiliCookie())
						throw new Error('请先登录 Bilibili')

					if (!bvid) throw new Error('曲目缺少 Bilibili 元数据')

					const folders = await returnOrThrowAsync(
						bilibiliApi.getTargetVideoFavoriteStatus({
							userMid: activeMid,
							bvid,
						}),
					)

					const folder =
						folders.find((entry) => ((entry.attr ?? 0) >> 1) % 2 === 0) ??
						folders[0]

					if (!folder) throw new Error('还没有可用的收藏夹')
					stateKey = `${activeMid}:${item.uniqueKey}`
					liked = folder.fav_state !== 1
					await returnOrThrowAsync(
						bilibiliApi.dealFavoriteForOneVideo({
							bvid,
							addToFavoriteIds: liked ? [String(folder.id)] : [],
							delInFavoriteIds: liked ? [] : [String(folder.id)],
						}),
					)
					await queryClient.invalidateQueries({
						queryKey: favoriteListQueryKeys.all,
					})
				}

				setRemoteLikes((previous) => new Map(previous).set(stateKey, liked))
				toast.success(liked ? '已收藏' : '已取消收藏')

				return
			}

			if (action === 'radio') {
				await (options.onStartRadio ?? startTrackRadio)(item)

				return
			}

			if (action === 'youtubePlaylist') {
				if (item.source !== 'youtube' || !onAddToYouTubePlaylist)
					throw new Error('尚未接入 YouTube Music 歌单')
				await onAddToYouTubePlaylist(item)

				return
			}

			if (action === 'detail') {
				if (item.source === 'youtube' && item.youtubeSong) {
					await Linking.openURL(
						`https://music.youtube.com/watch?v=${encodeURIComponent(item.youtubeSong.videoId)}`,
					)
				} else if (item.bilibiliTrack) {
					router.push({
						pathname: '/playlist/remote/multipage/[bvid]',
						params: { bvid: item.bilibiliTrack.bilibiliMetadata.bvid },
					})
				}

				return
			}

			const track = await persistUnifiedTrack(item)

			if (action === 'localPlaylist') {
				openModal('UpdateTrackLocalPlaylists', { track })

				return
			}

			const added = await addToQueue({
				tracks: [track],
				playNow: action === 'play',
				startFromKey: action === 'play' ? track.uniqueKey : undefined,
				playNext: action === 'next',
				clearQueue: false,
			})

			if (!added) throw new Error('未能添加到播放队列')

			if (action !== 'play')
				toast.success(
					action === 'next' ? '已添加到下一首播放' : '已加入播放队列',
				)
		},
		onError: (error) =>
			toastAndLogError('曲目操作失败', error, 'VV.TrackActions'),
	})

	const run = (item: UnifiedMusicTrack, action: TrackAction) =>
		mutation.mutateAsync({ item, action })

	const buildMenuItems = (item: UnifiedMusicTrack): TrackMenuItem[] => {
		const menuItem = (title: string, action: TrackAction): TrackMenuItem => ({
			title,
			onPress: () => mutation.mutate({ item, action }),
		})

		const items = [
			menuItem('立即播放', 'play'),
			menuItem('下一首播放', 'next'),
			menuItem('加入播放队列', 'enqueue'),
		]

		items.push(menuItem('开启相似漫游', 'radio'))
		items.push(
			menuItem(
				isRemoteFavorite(item) ? '取消远端收藏' : '收藏到远端',
				'favorite',
			),
			menuItem('添加到本地歌单', 'localPlaylist'),
		)

		if (item.source === 'youtube' && onAddToYouTubePlaylist)
			items.push(menuItem('添加到 YouTube Music 歌单', 'youtubePlaylist'))
		items.push(
			{ title: '查看作者', onPress: () => openArtist(item) },
			menuItem('查看详情', 'detail'),
		)

		return items
	}

	return {
		persistUnifiedTrack,
		playNow: (item: UnifiedMusicTrack) => run(item, 'play'),
		playNext: (item: UnifiedMusicTrack) => run(item, 'next'),
		enqueue: (item: UnifiedMusicTrack) => run(item, 'enqueue'),
		addToLocalPlaylist: (item: UnifiedMusicTrack) => run(item, 'localPlaylist'),
		toggleRemoteFavorite: (item: UnifiedMusicTrack) => run(item, 'favorite'),
		startRadio: (item: UnifiedMusicTrack) => run(item, 'radio'),
		addToYouTubePlaylist: (item: UnifiedMusicTrack) =>
			run(item, 'youtubePlaylist'),
		openDetail: (item: UnifiedMusicTrack) => run(item, 'detail'),
		openArtist,
		buildMenuItems,
		isRemoteFavorite,
		isPending: mutation.isPending,
	}
}
