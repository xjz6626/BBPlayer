import { useState } from 'react'
import { ScrollView, StyleSheet } from 'react-native'
import { Button, Dialog, Portal, Text } from 'react-native-paper'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import {
	addSongToYouTubePlaylist,
	browseYouTubeMusic,
	youtubeCloudKey,
} from '@/features/youtube/api'
import { youtubeItemKey } from '@/features/youtube/parsers'
import type {
	YouTubeCollectionItem,
	YouTubeSongItem,
} from '@/features/youtube/types'
import {
	useYouTubeAccount,
	YouTubeAccountDialog,
} from '@/features/youtube/YouTubeAccountDialog'
import {
	useTracedInfiniteQuery,
	useTracedMutation,
} from '@/hooks/utils/useTracedQuery'
import { queryClient } from '@/lib/config/queryClient'
import { toastAndLogError } from '@/utils/error-handling'
import toast from '@/utils/toast'

const firstPage = (): string | null => null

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

	const feed = useTracedInfiniteQuery({
		span: { name: 'youtube.playlist.picker' },
		queryKey: [
			...youtubeCloudKey,
			account?.revision ?? 'guest',
			'playlist-picker',
		],
		queryFn: ({ pageParam }) =>
			browseYouTubeMusic('FEmusic_liked_playlists', pageParam),
		initialPageParam: firstPage(),
		getNextPageParam: (page, _pages, _param, params) =>
			page.continuation && !params.includes(page.continuation)
				? page.continuation
				: undefined,
		enabled: !!song && !!account,
		meta: { silent: true },
	})

	const mutation = useTracedMutation({
		span: { name: 'youtube.playlist.add_song' },
		mutationFn: async (playlist: YouTubeCollectionItem) => {
			if (!song) throw new Error('没有选择曲目')
			await addSongToYouTubePlaylist(song, playlist)
			await queryClient.invalidateQueries({ queryKey: youtubeCloudKey })
		},
		onSuccess: () => {
			toast.success('已添加到 YouTube Music 歌单')
			onDismiss()
		},
		onError: (error) =>
			toastAndLogError(
				'添加失败，请确认歌单编辑权限',
				error,
				'YouTube.PlaylistPicker',
			),
	})

	const playlists = Array.from(
		new Map<string, YouTubeCollectionItem>(
			(feed.data?.pages.flatMap((page) => page.items) ?? []).flatMap<
				[string, YouTubeCollectionItem]
			>((item) =>
				item.kind === 'playlist' && item.browseId !== 'VLLM'
					? [[youtubeItemKey(item), item]]
					: [],
			),
		).values(),
	)

	const content = (
		<>
			<Dialog.Title>添加到 YouTube Music 歌单</Dialog.Title>
			<Dialog.ScrollArea>
				<ScrollView style={styles.list}>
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
								disabled={mutation.isPending}
								onPress={() => mutation.mutate(playlist)}
							>
								{playlist.title}
							</Button>
						))
					)}
					{!!account &&
						!feed.isPending &&
						!feed.isError &&
						!playlists.length && <Text>还没有可用的歌单</Text>}
					{feed.isError && (
						<Button
							onPress={() =>
								void (feed.isFetchNextPageError
									? feed.fetchNextPage()
									: feed.refetch())
							}
						>
							加载失败，重试
						</Button>
					)}
					{feed.hasNextPage && (
						<Button
							loading={feed.isFetchingNextPage}
							disabled={feed.isFetchingNextPage}
							onPress={() => void feed.fetchNextPage()}
						>
							加载更多
						</Button>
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
						visible={!!song && !accountVisible}
						onDismiss={mutation.isPending ? undefined : onDismiss}
					>
						{content}
					</Dialog>
				</Portal>
			)}
			<YouTubeAccountDialog
				visible={accountVisible}
				onDismiss={() => setAccountVisible(false)}
			/>
		</>
	)
}

const styles = StyleSheet.create({ list: { maxHeight: 360 } })
