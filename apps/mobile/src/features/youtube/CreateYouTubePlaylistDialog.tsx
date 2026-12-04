import { useState } from 'react'
import { ScrollView, StyleSheet } from 'react-native'
import {
	Button,
	Dialog,
	Portal,
	SegmentedButtons,
	TextInput,
} from 'react-native-paper'

import { createYouTubePlaylist, youtubeCloudKey } from '@/features/youtube/api'
import type {
	YouTubeCollectionItem,
	YouTubeSongItem,
} from '@/features/youtube/types'
import { useTracedMutation } from '@/hooks/utils/useTracedQuery'
import { queryClient } from '@/lib/config/queryClient'
import { toastAndLogError } from '@/utils/error-handling'
import toast from '@/utils/toast'

export function CreateYouTubePlaylistDialog({
	visible,
	onDismiss,
	initialSong,
	onCreated,
	hosted = false,
}: {
	visible: boolean
	onDismiss: () => void
	initialSong?: YouTubeSongItem
	onCreated?: (playlist: YouTubeCollectionItem) => void
	hosted?: boolean
}) {
	const [title, setTitle] = useState('')
	const [description, setDescription] = useState('')

	const [privacyStatus, setPrivacyStatus] = useState<
		'PRIVATE' | 'UNLISTED' | 'PUBLIC'
	>('PRIVATE')

	const mutation = useTracedMutation({
		span: { name: 'youtube.playlist.create' },
		mutationFn: () =>
			createYouTubePlaylist({
				title,
				description,
				privacyStatus,
				videoIds: initialSong ? [initialSong.videoId] : undefined,
			}),
		onSuccess: (playlist) => {
			void queryClient.invalidateQueries({ queryKey: youtubeCloudKey })
			toast.success(
				initialSong ? '已新建歌单并加入当前歌曲' : '已新建 YouTube Music 歌单',
			)
			setTitle('')
			setDescription('')
			setPrivacyStatus('PRIVATE')
			onCreated?.(playlist)
			onDismiss()
		},
		onError: (error) =>
			toastAndLogError(error.message, error, 'YouTube.CreatePlaylist'),
	})

	const content = (
		<>
			<Dialog.Title>新建 YouTube Music 歌单</Dialog.Title>
			<Dialog.ScrollArea>
				<ScrollView
					contentContainerStyle={styles.content}
					keyboardShouldPersistTaps='handled'
				>
					<TextInput
						label='歌单名称（必填）'
						value={title}
						onChangeText={setTitle}
						mode='outlined'
						disabled={mutation.isPending}
						maxLength={150}
						testID='youtube-playlist-title'
					/>
					<TextInput
						label='简介（可选）'
						value={description}
						onChangeText={setDescription}
						mode='outlined'
						multiline
						disabled={mutation.isPending}
						maxLength={5000}
					/>
					<SegmentedButtons
						value={privacyStatus}
						onValueChange={(value) => {
							if (
								value === 'PRIVATE' ||
								value === 'UNLISTED' ||
								value === 'PUBLIC'
							)
								setPrivacyStatus(value)
						}}
						buttons={[
							{
								value: 'PRIVATE',
								label: '私密',
								disabled: mutation.isPending,
							},
							{
								value: 'UNLISTED',
								label: '不公开',
								disabled: mutation.isPending,
							},
							{
								value: 'PUBLIC',
								label: '公开',
								disabled: mutation.isPending,
							},
						]}
					/>
				</ScrollView>
			</Dialog.ScrollArea>
			<Dialog.Actions>
				<Button
					disabled={mutation.isPending}
					onPress={onDismiss}
				>
					取消
				</Button>
				<Button
					testID='youtube-playlist-create-confirm'
					disabled={!title.trim() || mutation.isPending}
					loading={mutation.isPending}
					onPress={() => mutation.mutate()}
				>
					{initialSong ? '新建并加入歌曲' : '新建歌单'}
				</Button>
			</Dialog.Actions>
		</>
	)

	if (hosted) return visible ? content : null

	return (
		<Portal>
			<Dialog
				visible={visible}
				dismissable={!mutation.isPending}
				onDismiss={onDismiss}
			>
				{content}
			</Dialog>
		</Portal>
	)
}

const styles = StyleSheet.create({ content: { paddingVertical: 16, gap: 12 } })
