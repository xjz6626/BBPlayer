import { useRef, useState } from 'react'
import { Platform } from 'react-native'

import {
	extractYouTubeChannelId,
	playerTrackToYouTubeSong,
} from '@/features/vv/playerTargets'
import {
	getSubscribedArtistList,
	getYouTubeAccount,
	getYouTubeTrackDetails,
	likeYouTubeSong,
	subscribeYouTubeArtist,
	youtubeCloudKey,
} from '@/features/youtube/api'
import { updateYouTubeFavoriteCache } from '@/features/youtube/favoriteCache'
import type { YouTubeSongItem } from '@/features/youtube/types'
import { useYouTubeAccount } from '@/features/youtube/YouTubeAccountDialog'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { useTracedMutation, useTracedQuery } from '@/hooks/utils/useTracedQuery'
import { queryClient } from '@/lib/config/queryClient'
import type { Track } from '@/types/core/media'
import { toastAndLogError } from '@/utils/error-handling'
import toast from '@/utils/toast'

export function useYouTubePlayerActions(track: Track | null | undefined) {
	const { data: account } = useYouTubeAccount()
	const [accountVisible, setAccountVisible] = useState(false)
	const [likes, setLikes] = useState(new Map<string, boolean>())
	const [subscriptions, setSubscriptions] = useState(new Map<string, boolean>())
	const likeBusy = useRef(false)
	const followBusy = useRef(false)
	const isYouTube = Platform.OS === 'android' && track?.source === 'youtube'
	const song = isYouTube ? playerTrackToYouTubeSong(track) : null
	const videoId = song?.videoId ?? ''
	const channelId = extractYouTubeChannelId(song?.artistUrl)
	const revision = account?.revision ?? 'guest'
	const likeKey = `${revision}:${videoId}`
	const followKey = `${revision}:${channelId}`

	const details = useTracedQuery({
		span: { name: 'youtube.player.song' },
		queryKey: [...youtubeCloudKey, 'player-song', revision, videoId],
		queryFn: () => getYouTubeTrackDetails(videoId),
		enabled: isYouTube && !!account,
		meta: { silent: true },
	})

	const artists = useTracedQuery({
		span: { name: 'youtube.player.followed_artists' },
		queryKey: [...youtubeCloudKey, 'subscribed-artists', revision],
		queryFn: ({ signal }) => getSubscribedArtistList(signal),
		enabled: isYouTube && !!account && !!channelId,
		staleTime: 5 * 60 * 1000,
		meta: { silent: true },
	})

	const liked = likes.get(likeKey) ?? details.data?.likeStatus === 'LIKE'

	const followed =
		subscriptions.get(followKey) ??
		(!!channelId && !!artists.data?.ids.has(channelId))

	const like = useTracedMutation({
		span: { name: 'youtube.player.like' },
		mutationFn: async (action: {
			song: YouTubeSongItem
			key: string
			revision: string
			liked: boolean
			previous: boolean
		}) => {
			const active = await getYouTubeAccount()

			if (active?.revision !== action.revision)
				throw new Error('账号已变更，请重试')
			await likeYouTubeSong(action.song, action.liked)
		},
		onMutate: (action) => {
			setLikes((previous) => new Map(previous).set(action.key, action.liked))
		},
		onSuccess: (_result, action) => {
			updateYouTubeFavoriteCache(
				queryClient,
				action.revision,
				action.song,
				action.liked,
			)
			toast.success(action.liked ? '已喜欢' : '已取消喜欢')
		},
		onError: (error, action) => {
			setLikes((previous) => new Map(previous).set(action.key, action.previous))
			toastAndLogError('更新喜欢状态失败', error, 'Player.YouTube')
		},
		onSettled: () => {
			likeBusy.current = false
		},
	})

	const follow = useTracedMutation({
		span: { name: 'youtube.player.subscribe' },
		mutationFn: async (action: {
			channelId: string
			key: string
			revision: string
			followed: boolean
			previous: boolean
		}) => {
			const active = await getYouTubeAccount()

			if (active?.revision !== action.revision)
				throw new Error('账号已变更，请重试')
			await subscribeYouTubeArtist(action.channelId, action.followed)
		},
		onMutate: (action) => {
			setSubscriptions((previous) =>
				new Map(previous).set(action.key, action.followed),
			)
		},
		onSuccess: (_result, action) => {
			toast.success(action.followed ? '已关注' : '已取消关注')
		},
		onError: (error, action) => {
			setSubscriptions((previous) =>
				new Map(previous).set(action.key, action.previous),
			)
			toastAndLogError('更新关注状态失败', error, 'Player.YouTube')
		},
		onSettled: async () => {
			try {
				await queryClient.invalidateQueries({ queryKey: youtubeCloudKey })
			} finally {
				followBusy.current = false
			}
		},
	})

	return {
		isYouTube,
		accountVisible,
		dismissAccount: () => setAccountVisible(false),
		liked,
		followed,
		canFollow: isYouTube && !!account && !!channelId,
		likePending: like.isPending || (!!account && details.isPending),
		followPending: artists.isPending || follow.isPending,
		toggleLike: () => {
			if (!song || likeBusy.current) return

			if (!account) {
				setAccountVisible(true)

				return
			}

			if (details.isPending) return
			likeBusy.current = true
			like.mutate({
				song,
				key: likeKey,
				revision,
				liked: !liked,
				previous: liked,
			})
		},
		toggleFollow: () => {
			if (!channelId || !account || followBusy.current || artists.isPending)
				return
			followBusy.current = true
			follow.mutate({
				channelId,
				key: followKey,
				revision,
				followed: !followed,
				previous: followed,
			})
		},
		addToPlaylist: () => {
			if (!song) return

			if (!account) {
				setAccountVisible(true)

				return
			}

			useModalStore.getState().open('AddSongToYouTubePlaylist', { song })
		},
	}
}
