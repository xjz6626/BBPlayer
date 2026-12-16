import type {
	ExternalPlaylistProvider,
	IpcArgs,
	PlaylistImportResult,
} from '@shared/ipc'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { Download } from 'lucide-react'
import { useState } from 'react'

import { Spinner } from '@/components/Controls'
import { localPlaylistsQuery } from '@/hooks/useLibraryData'

const PROVIDERS = [
	{ id: 'auto', label: '自动识别' },
	{ id: 'netease', label: '网易云音乐' },
	{ id: 'qqmusic', label: 'QQ 音乐' },
	{ id: 'bilibili', label: 'Bilibili' },
	{ id: 'youtube', label: 'YouTube' },
] satisfies { id: 'auto' | ExternalPlaylistProvider; label: string }[]

export function ExternalImportPanel({
	onImported,
}: {
	onImported: (result: PlaylistImportResult) => void
}) {
	const [input, setInput] = useState('')
	const [playlistName, setPlaylistName] = useState('')

	const [providerHint, setProviderHint] = useState<
		'auto' | ExternalPlaylistProvider
	>('auto')

	const queryClient = useQueryClient()

	const importPlaylist = useMutation({
		mutationFn: (params: IpcArgs<'externalImport:importPlaylist'>[0]) =>
			window.vvplayer.externalImport.importPlaylist(params),
		onSuccess: async (result) => {
			await queryClient.invalidateQueries({
				queryKey: localPlaylistsQuery.queryKey,
			})
			onImported(result)
		},
	})

	return (
		<section className='library-panel glass import-panel'>
			<h2>外部歌单导入</h2>
			<form
				className='stage-form'
				onSubmit={(event) => {
					event.preventDefault()
					importPlaylist.mutate({
						input: input.trim(),
						providerHint,
						playlistName: playlistName.trim() || undefined,
					})
				}}
			>
				<label>
					歌单链接或 ID
					<input
						className='stage-input'
						required
						value={input}
						onChange={(event) => setInput(event.currentTarget.value)}
						placeholder='网易云、QQ 音乐、B 站收藏夹或合集、YouTube 歌单'
					/>
				</label>
				<label>
					来源
					<select
						className='stage-input'
						value={providerHint}
						onChange={(event) => {
							const provider = PROVIDERS.find(
								({ id }) => id === event.currentTarget.value,
							)

							if (provider) setProviderHint(provider.id)
						}}
					>
						{PROVIDERS.map(({ id, label }) => (
							<option
								key={id}
								value={id}
							>
								{label}
							</option>
						))}
					</select>
				</label>
				<label>
					本地歌单名称（可选）
					<input
						className='stage-input'
						value={playlistName}
						onChange={(event) => setPlaylistName(event.currentTarget.value)}
					/>
				</label>
				{importPlaylist.error && (
					<p
						className='playback-error'
						role='alert'
					>
						{importPlaylist.error.message}
					</p>
				)}
				<div className='stage-toolbar'>
					<button
						className='button primary'
						disabled={importPlaylist.isPending || !input.trim()}
					>
						{importPlaylist.isPending ? <Spinner /> : <Download />} 导入歌单
					</button>
				</div>
			</form>
		</section>
	)
}

export function ImportSummary({ result }: { result: PlaylistImportResult }) {
	return (
		<div className='import-summary glass'>
			<p role='status'>
				已导入「{result.playlist.name}」 · 共 {result.total} 首 · 匹配{' '}
				{result.matched} 首 · 未匹配 {result.unmatched.length} 首
			</p>
			{Boolean(result.unmatched.length) && (
				<details>
					<summary>查看未匹配歌曲</summary>
					<ul className='dialog-list'>
						{[...new Set(result.unmatched)].map((title) => (
							<li key={title}>{title}</li>
						))}
					</ul>
				</details>
			)}
		</div>
	)
}
