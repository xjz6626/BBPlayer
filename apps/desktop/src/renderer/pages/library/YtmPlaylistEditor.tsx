import type { YouTubeCollectionItem } from '@bbplayer/vv-core'
import type { YtmPlaylistItem } from '@shared/ipc'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { Spinner } from '@/components/Controls'
import { DesktopDialog } from '@/components/DesktopDialog'
import { LibraryLoadMore } from '@/components/LibraryControls'

const PRIVACY = [
	{ id: 'PRIVATE', label: '私享' },
	{ id: 'UNLISTED', label: '不公开' },
	{ id: 'PUBLIC', label: '公开' },
] as const

interface RemovableTrack extends YtmPlaylistItem {
	title: string
}

const NO_REMOVABLE_TRACKS: RemovableTrack[] = []

interface YtmPlaylistEditorProps {
	playlist?: YouTubeCollectionItem
	removable?: RemovableTrack[]
	loadMore?: () => void
	loadingMore?: boolean
	loadError?: Error | null
	onSaved: (playlist: YouTubeCollectionItem) => void
	onClose: () => void
}

export function YtmPlaylistEditor({
	playlist,
	removable = NO_REMOVABLE_TRACKS,
	loadMore,
	loadingMore,
	loadError,
	onSaved,
	onClose,
}: YtmPlaylistEditorProps) {
	const [title, setTitle] = useState(playlist?.title ?? '')
	const [description, setDescription] = useState('')
	const [updateDescription, setUpdateDescription] = useState(false)

	const [privacy, setPrivacy] =
		useState<(typeof PRIVACY)[number]['id']>('PRIVATE')

	const [selected, setSelected] = useState(() => new Set<string>())
	const queryClient = useQueryClient()

	const save = useMutation({
		mutationFn: async () => {
			const library = window.vvplayer.library

			if (!playlist)
				return library.createYtmPlaylist({ title, description, privacy })

			await library.editYtmPlaylist({
				playlistId: playlist.browseId,
				title: title.trim() === playlist.title ? undefined : title,
				description: updateDescription ? description : undefined,
				removeItems: removable.flatMap(({ setVideoId, videoId }) =>
					selected.has(setVideoId) ? [{ setVideoId, videoId }] : [],
				),
			})

			return { ...playlist, title: title.trim() }
		},
		onSuccess: async (updated) => {
			await queryClient.invalidateQueries({ queryKey: ['library', 'youtube'] })
			onSaved(updated)
		},
	})

	const changed =
		!playlist ||
		title.trim() !== playlist.title ||
		updateDescription ||
		selected.size > 0

	return (
		<DesktopDialog
			title={playlist ? '编辑 YT 歌单' : '新建 YT 歌单'}
			busy={save.isPending}
			onClose={onClose}
		>
			<form
				className='stage-form'
				onSubmit={(event) => {
					event.preventDefault()
					save.mutate()
				}}
			>
				<label>
					名称
					<input
						className='stage-input'
						required
						value={title}
						onChange={(event) => setTitle(event.currentTarget.value)}
					/>
				</label>
				{playlist && (
					<label className='stage-checkbox'>
						<input
							type='checkbox'
							checked={updateDescription}
							onChange={(event) =>
								setUpdateDescription(event.currentTarget.checked)
							}
						/>
						更新简介
					</label>
				)}
				{(!playlist || updateDescription) && (
					<label>
						简介
						<textarea
							className='stage-input'
							rows={3}
							value={description}
							onChange={(event) => setDescription(event.currentTarget.value)}
						/>
					</label>
				)}
				{!playlist && (
					<label>
						可见性
						<select
							className='stage-input'
							value={privacy}
							onChange={(event) => {
								const choice = PRIVACY.find(
									({ id }) => id === event.currentTarget.value,
								)

								if (choice) setPrivacy(choice.id)
							}}
						>
							{PRIVACY.map(({ id, label }) => (
								<option
									value={id}
									key={id}
								>
									{label}
								</option>
							))}
						</select>
					</label>
				)}
				{Boolean(removable.length) && (
					<fieldset
						className='yt-remove-tracks'
						disabled={save.isPending}
					>
						<legend>选择要移除的歌曲</legend>
						<ul className='dialog-list'>
							{removable.map(({ setVideoId, title: trackTitle }) => (
								<li key={setVideoId}>
									<label className='stage-checkbox'>
										<input
											type='checkbox'
											checked={selected.has(setVideoId)}
											onChange={(event) => {
												const next = new Set(selected)

												if (event.currentTarget.checked) next.add(setVideoId)
												else next.delete(setVideoId)
												setSelected(next)
											}}
										/>
										{trackTitle}
									</label>
								</li>
							))}
						</ul>
					</fieldset>
				)}
				{loadError && (
					<p
						className='playback-error'
						role='alert'
					>
						{loadError.message}
					</p>
				)}
				{loadMore && (
					<LibraryLoadMore
						busy={Boolean(loadingMore) || save.isPending}
						onLoad={loadMore}
					/>
				)}
				{save.error && (
					<p
						className='playback-error'
						role='alert'
					>
						{save.error.message}
					</p>
				)}
				<div className='dialog-actions'>
					<button
						className='button primary'
						disabled={save.isPending || !title.trim() || !changed}
					>
						{save.isPending && <Spinner />} 保存
					</button>
				</div>
			</form>
		</DesktopDialog>
	)
}
