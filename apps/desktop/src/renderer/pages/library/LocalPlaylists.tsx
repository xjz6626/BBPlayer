import type { LocalPlaylist } from '@shared/ipc'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ArrowDown, ArrowUp, Pencil, Plus, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { FeedStatus, IconButton, Spinner } from '@/components/Controls'
import { DesktopDialog } from '@/components/DesktopDialog'
import {
	CollectionActions,
	CollectionEntry,
} from '@/components/LibraryControls'
import { OfflineCollectionAction } from '@/components/OfflineActions'
import { TrackRow, type SimilarRadioAction } from '@/components/TrackRow'
import { localPlaylistsQuery } from '@/hooks/useLibraryData'

interface PlaylistEditorProps {
	playlist?: LocalPlaylist
	onSaved: (id: string) => void
	onClose: () => void
}

function PlaylistEditor({ playlist, onSaved, onClose }: PlaylistEditorProps) {
	const [name, setName] = useState(playlist?.name ?? '')
	const [description, setDescription] = useState(playlist?.description ?? '')
	const queryClient = useQueryClient()

	const save = useMutation({
		mutationFn: () =>
			playlist
				? window.vvplayer.library.updateLocalPlaylist({
						id: playlist.id,
						name,
						description,
					})
				: window.vvplayer.library.createLocalPlaylist({ name, description }),
		onSuccess: async (saved) => {
			await queryClient.invalidateQueries({
				queryKey: localPlaylistsQuery.queryKey,
			})
			onSaved(saved.id)
		},
	})

	return (
		<DesktopDialog
			title={playlist ? '编辑本地歌单' : '新建本地歌单'}
			onClose={onClose}
			busy={save.isPending}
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
						value={name}
						onChange={(event) => setName(event.currentTarget.value)}
					/>
				</label>
				<label>
					简介
					<textarea
						className='stage-input'
						rows={4}
						value={description}
						onChange={(event) => setDescription(event.currentTarget.value)}
					/>
				</label>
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
						disabled={save.isPending || !name.trim()}
					>
						{save.isPending && <Spinner />} 保存
					</button>
				</div>
			</form>
		</DesktopDialog>
	)
}

interface LocalPlaylistsProps {
	selected: string | null
	setSelected: (id: string | null) => void
	similar: SimilarRadioAction
}

export function LocalPlaylists({
	selected,
	setSelected,
	similar,
}: LocalPlaylistsProps) {
	const queryClient = useQueryClient()

	const {
		data: playlists,
		isPending,
		error,
		refetch,
	} = useQuery(localPlaylistsQuery)

	const [dialog, setDialog] = useState<'create' | 'edit' | 'delete' | null>(
		null,
	)

	const playlist = playlists?.find(({ id }) => id === selected)
	const library = window.vvplayer.library

	const update = useMutation({
		mutationFn: (change: () => Promise<void | LocalPlaylist>) => change(),
		onSuccess: async () => {
			await queryClient.invalidateQueries({
				queryKey: localPlaylistsQuery.queryKey,
			})

			if (dialog === 'delete') {
				setSelected(null)
				setDialog(null)
			}
		},
	})

	function selectPlaylist(id: string) {
		if (update.isPending) return
		update.reset()
		setSelected(id)
	}

	return (
		<div className='library-split'>
			<div className='library-panel glass'>
				<button
					type='button'
					className='button'
					onClick={() => setDialog('create')}
					disabled={update.isPending}
				>
					<Plus /> 新建歌单
				</button>
				<FeedStatus
					busy={isPending}
					error={error}
					onRetry={() => void refetch()}
					empty={!playlists?.length}
					emptyMessage='暂无本地歌单'
				/>
				<ul className='collection-list'>
					{playlists?.map((entry) => (
						<li key={entry.id}>
							<CollectionEntry
								title={entry.name}
								subtitle={entry.tracks.length + ' 首'}
								active={entry.id === selected}
								onClick={() => selectPlaylist(entry.id)}
							/>
						</li>
					))}
				</ul>
			</div>
			{playlist ? (
				<section className='library-panel glass'>
					<h2>{playlist.name}</h2>
					{playlist.description && (
						<p className='collection-description'>{playlist.description}</p>
					)}
					<CollectionActions tracks={playlist.tracks}>
						<OfflineCollectionAction tracks={playlist.tracks} />
						<button
							type='button'
							className='button'
							disabled={update.isPending}
							onClick={() => setDialog('edit')}
						>
							<Pencil /> 编辑
						</button>
						<button
							type='button'
							className='button'
							disabled={update.isPending}
							onClick={() => {
								update.reset()
								setDialog('delete')
							}}
						>
							<Trash2 /> 删除歌单
						</button>
					</CollectionActions>
					{update.error && dialog !== 'delete' && (
						<p
							className='playback-error'
							role='alert'
						>
							{update.error.message}
						</p>
					)}
					{!playlist.tracks.length && (
						<p className='feed-status'>此歌单暂无歌曲</p>
					)}
					<ul className='track-list'>
						{playlist.tracks.map((track, index) => (
							<TrackRow
								key={track.uniqueKey}
								track={track}
								similar={similar}
							>
								<IconButton
									label='上移'
									disabled={update.isPending || index === 0}
									onClick={() =>
										update.mutate(() =>
											library.reorderLocalPlaylistTrack({
												id: playlist.id,
												fromIndex: index,
												toIndex: index - 1,
											}),
										)
									}
								>
									<ArrowUp />
								</IconButton>
								<IconButton
									label='下移'
									disabled={
										update.isPending || index === playlist.tracks.length - 1
									}
									onClick={() =>
										update.mutate(() =>
											library.reorderLocalPlaylistTrack({
												id: playlist.id,
												fromIndex: index,
												toIndex: index + 1,
											}),
										)
									}
								>
									<ArrowDown />
								</IconButton>
								<IconButton
									label='从歌单移除'
									disabled={update.isPending}
									onClick={() =>
										update.mutate(() =>
											library.removeTrackFromLocalPlaylist({
												id: playlist.id,
												uniqueKey: track.uniqueKey,
											}),
										)
									}
								>
									<Trash2 />
								</IconButton>
							</TrackRow>
						))}
					</ul>
				</section>
			) : (
				<p className='feed-status'>选择一个本地歌单</p>
			)}
			{(dialog === 'create' || (dialog === 'edit' && playlist)) && (
				<PlaylistEditor
					playlist={dialog === 'edit' ? playlist : undefined}
					onClose={() => setDialog(null)}
					onSaved={(id) => {
						setSelected(id)
						setDialog(null)
					}}
				/>
			)}
			{dialog === 'delete' && playlist && (
				<DesktopDialog
					title='删除本地歌单'
					busy={update.isPending}
					onClose={() => setDialog(null)}
				>
					<p>删除「{playlist.name}」？</p>
					{update.error && (
						<p
							className='playback-error'
							role='alert'
						>
							{update.error.message}
						</p>
					)}
					<div className='dialog-actions'>
						<button
							type='button'
							className='button'
							disabled={update.isPending}
							onClick={() => setDialog(null)}
						>
							取消
						</button>
						<button
							type='button'
							className='button danger'
							disabled={update.isPending}
							onClick={() =>
								update.mutate(() => library.deleteLocalPlaylist(playlist.id))
							}
						>
							{update.isPending && <Spinner />} 删除
						</button>
					</div>
				</DesktopDialog>
			)}
		</div>
	)
}
