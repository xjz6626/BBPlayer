import type { UnifiedTrack } from '@bbplayer/vv-core'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { FeedStatus, Spinner } from '@/components/Controls'
import { DesktopDialog } from '@/components/DesktopDialog'
import { CollectionEntry, LibraryTabs } from '@/components/LibraryControls'
import {
	localPlaylistsQuery,
	ytEditablePlaylistsQuery,
} from '@/hooks/useLibraryData'
import { playerStore } from '@/stores/usePlayerStore'

const DESTINATIONS = [
	{ id: 'local', label: '本地歌单' },
	{ id: 'youtube', label: 'YT Music' },
] as const

interface AddToPlaylistModalProps {
	tracks: UnifiedTrack[]
	localOnly: boolean
	onClose: () => void
}

type Destination =
	| { kind: 'local' | 'youtube'; id: string }
	| { kind: 'create'; name: string }

export function AddToPlaylistModal({
	tracks,
	localOnly,
	onClose,
}: AddToPlaylistModalProps) {
	const [tab, setTab] = useState<(typeof DESTINATIONS)[number]['id']>('local')
	const [name, setName] = useState('')
	const [selected, setSelected] = useState('')
	const queryClient = useQueryClient()
	const local = useQuery(localPlaylistsQuery)

	const youtube = useQuery({
		...ytEditablePlaylistsQuery,
		enabled: tab === 'youtube',
	})

	const videoIds = tracks.flatMap((track) =>
		track.youtubeSong ? [track.youtubeSong.videoId] : [],
	)

	const library = window.vvplayer.library

	const add = useMutation({
		mutationFn: async (destination: Destination) => {
			if (destination.kind === 'youtube') {
				await library.editYtmPlaylist({
					playlistId: destination.id,
					addVideoIds: videoIds,
				})
				await queryClient.invalidateQueries({
					queryKey: ['library', 'youtube'],
				})

				return
			}

			let id = 'id' in destination ? destination.id : selected

			if (destination.kind === 'create') {
				const created = await library.createLocalPlaylist({
					name: destination.name,
				})

				id = created.id
				setName('')
				setSelected(id)
				await queryClient.invalidateQueries({
					queryKey: localPlaylistsQuery.queryKey,
				})
			}

			await library.addTracksToLocalPlaylist({ id, tracks })
			await queryClient.invalidateQueries({
				queryKey: localPlaylistsQuery.queryKey,
			})
		},
		onSuccess: () => {
			playerStore.getState().pushToast('已添加到歌单', 'success')
			onClose()
		},
	})

	function selectTab(value: (typeof DESTINATIONS)[number]['id']) {
		if (add.isPending) return
		setTab(value)
		setSelected('')
		add.reset()
	}

	return (
		<DesktopDialog
			title={'添加到歌单 · ' + tracks.length + ' 首'}
			busy={add.isPending}
			onClose={onClose}
		>
			{!localOnly && videoIds.length === tracks.length && (
				<LibraryTabs
					label='歌单类型'
					items={DESTINATIONS}
					value={tab}
					onChange={selectTab}
				/>
			)}
			{tab === 'local' ? (
				<>
					<FeedStatus
						busy={local.isPending}
						error={local.error}
						onRetry={() => void local.refetch()}
						empty={!local.data?.length}
						emptyMessage='暂无本地歌单'
					/>
					<ul className='dialog-list'>
						{local.data?.map((playlist) => (
							<li key={playlist.id}>
								<CollectionEntry
									title={playlist.name}
									subtitle={playlist.tracks.length + ' 首'}
									active={selected === playlist.id}
									onClick={() => {
										if (!add.isPending) setSelected(playlist.id)
									}}
								/>
							</li>
						))}
					</ul>
					<form
						className='stage-toolbar'
						onSubmit={(event) => {
							event.preventDefault()
							add.mutate({ kind: 'create', name: name.trim() })
						}}
					>
						<input
							className='stage-input'
							aria-label='新歌单名称'
							placeholder='新歌单名称'
							required
							value={name}
							onChange={(event) => setName(event.currentTarget.value)}
						/>
						<button
							className='button'
							disabled={!name.trim() || add.isPending}
						>
							新建并添加
						</button>
					</form>
				</>
			) : (
				<>
					<FeedStatus
						busy={youtube.isPending}
						error={youtube.error}
						onRetry={() => void youtube.refetch()}
						empty={!youtube.data?.length}
						emptyMessage='暂无可编辑的 YT Music 歌单'
					/>
					<ul className='dialog-list'>
						{youtube.data?.map((playlist) => (
							<li key={playlist.browseId}>
								<CollectionEntry
									title={playlist.title}
									subtitle={playlist.subtitle}
									cover={playlist.coverUrl}
									active={selected === playlist.browseId}
									onClick={() => {
										if (!add.isPending) setSelected(playlist.browseId)
									}}
								/>
							</li>
						))}
					</ul>
				</>
			)}
			{add.error && (
				<p
					className='playback-error'
					role='alert'
				>
					{add.error.message}
				</p>
			)}
			<div className='dialog-actions'>
				<button
					type='button'
					className='button primary'
					disabled={!selected || add.isPending}
					onClick={() => add.mutate({ kind: tab, id: selected })}
				>
					{add.isPending && <Spinner />} 添加
				</button>
			</div>
		</DesktopDialog>
	)
}
