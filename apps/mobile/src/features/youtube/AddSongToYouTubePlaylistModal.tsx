import { useState } from 'react'
import { ScrollView, StyleSheet } from 'react-native'
import { Button, Dialog, Portal, Text } from 'react-native-paper'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import {
	addSongToYouTubePlaylist,
	getEditableYouTubePlaylists,
	youtubeCloudKey,
} from '@/features/youtube/api'
import { CreateYouTubePlaylistDialog } from '@/features/youtube/CreateYouTubePlaylistDialog'
import type {
	YouTubeCollectionItem,
	YouTubeSongItem,
} from '@/features/youtube/types'
import {
	useYouTubeAccount,
	YouTubeAccountDialog,
} from '@/features/youtube/YouTubeAccountDialog'
import { useTracedQuery, useTracedMutation } from '@/hooks/utils/useTracedQuery'
import { queryClient } from '@/lib/config/queryClient'
import { toastAndLogError } from '@/utils/error-handling'
import toast from '@/utils/toast'

export function AddSongToYouTubePlaylistModal({
	song,
	onDismiss,
	hosted = false,
}: {
	song: YouTubeSongItem | null
	onDismiss: () => void
	hosted?: boolean
}) {
	const { data: account } = useYouTubeAccount()
	const [accountVisible, setAccountVisible] = useState(false)
	const [createVisible, setCreateVisible] = useState(false)

	const feed = useTracedQuery({
		span: { name: 'youtube.playlist.picker' },
		queryKey: [
			...youtubeCloudKey,
			account?.revision ?? 'guest',
			'playlist-picker',
			song?.videoId,
		],
		queryFn: () => getEditableYouTubePlaylists(song?.videoId),
		enabled: !!song && !!account,
		meta: { silent: true },
	})

	const mutation = useTracedMutation({
		span: { name: 'youtube.playlist.add_song' },
		mutationFn: async (playlist: YouTubeCollectionItem) => {
			if (!song) throw new Error('没有选择曲目')
			const result = await addSongToYouTubePlaylist(song, playlist)
			await queryClient.invalidateQueries({ queryKey: youtubeCloudKey })

			return result
		},
		onSuccess: (result) => {
			toast.success(
				result.status === 'duplicate'
					? '该歌曲已在此歌单中'
					: '已添加到 YouTube Music 歌单',
			)
			onDismiss()
		},
		onError: (error) =>
			toastAndLogError(error.message, error, 'YouTube.PlaylistPicker'),
	})

	const playlists = feed.data ?? []

	if (hosted && createVisible && song)
		return (
			<CreateYouTubePlaylistDialog
				key={`${account?.revision}:${song.videoId}`}
				hosted
				visible
				initialSong={song}
				onDismiss={() => setCreateVisible(false)}
				onCreated={onDismiss}
			/>
		)

	const content = (
		<>
			<Dialog.Title>添加到 YouTube Music 歌单</Dialog.Title>
			<Dialog.ScrollArea>
				<ScrollView style={styles.list}>
					{!!account && (
						<Button
							icon='plus'
							mode='contained-tonal'
							disabled={mutation.isPending}
							testID='youtube-playlist-create'
							onPress={() => setCreateVisible(true)}
						>
							新建歌单
						</Button>
					)}
					{!account ? (
						<Button
							testID='youtube-playlist-connect-account'
							onPress={() => setAccountVisible(true)}
						>
							连接 YouTube Music 账号
						</Button>
					) : feed.isPending ? (
						<ActivityIndicator />
					) : (
						playlists.map((playlist) => (
							<Button
								key={playlist.browseId}
								icon={
									playlist.containsSelectedVideos === 'ALL'
										? 'check'
										: 'playlist-music'
								}
								disabled={mutation.isPending}
								onPress={() => mutation.mutate(playlist)}
							>
								{playlist.title}
								{playlist.containsSelectedVideos === 'ALL' ? ' · 已在歌单' : ''}
							</Button>
						))
					)}
					{!!account &&
						!feed.isPending &&
						!feed.isError &&
						!playlists.length && <Text>还没有可用的歌单</Text>}
					{feed.isError && (
						<Button onPress={() => void feed.refetch()}>加载失败，重试</Button>
					)}
				</ScrollView>
			</Dialog.ScrollArea>
			<Dialog.Actions>
				<Button
					disabled={mutation.isPending}
					onPress={onDismiss}
				>
					取消
				</Button>
			</Dialog.Actions>
		</>
	)

	return (
		<>
			{hosted ? (
				content
			) : (
				<Portal>
					<Dialog
						visible={!!song && !accountVisible && !createVisible}
						onDismiss={mutation.isPending ? undefined : onDismiss}
					>
						{content}
					</Dialog>
				</Portal>
			)}
			{!hosted && song && (
				<CreateYouTubePlaylistDialog
					key={`${account?.revision}:${song.videoId}`}
					visible={createVisible}
					initialSong={song}
					onDismiss={() => setCreateVisible(false)}
					onCreated={onDismiss}
				/>
			)}
			<YouTubeAccountDialog
				visible={accountVisible}
				onDismiss={() => setAccountVisible(false)}
			/>
		</>
	)
}

const styles = StyleSheet.create({ list: { maxHeight: 360 } })
