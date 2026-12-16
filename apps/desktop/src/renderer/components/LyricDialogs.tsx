import type { IpcArgs, LyricCandidate, ParsedLyrics } from '@shared/ipc'
import { useMutation } from '@tanstack/react-query'
import { useState } from 'react'

import { Spinner } from '@/components/Controls'
import { DesktopDialog } from '@/components/DesktopDialog'
import { formatDuration } from '@/utils/format'

const PROVIDERS = [
	{ id: 'all', name: '全部' },
	{ id: 'netease', name: '网易云' },
	{ id: 'qqmusic', name: 'QQ 音乐' },
	{ id: 'kugou', name: '酷狗' },
] as const

interface LyricSearchProps {
	uniqueKey: string
	keyword: string
	onSelect: (lyrics: ParsedLyrics) => Promise<void>
	onClose: () => void
}

export function LyricSearchDialog({
	uniqueKey,
	keyword,
	onSelect,
	onClose,
}: LyricSearchProps) {
	const [text, setText] = useState(keyword)

	const [provider, setProvider] =
		useState<(typeof PROVIDERS)[number]['id']>('all')

	const search = useMutation({
		mutationFn: (params: IpcArgs<'lyrics:searchCandidates'>[0]) =>
			window.vvplayer.lyrics.searchCandidates(params),
	})

	const select = useMutation({
		mutationFn: (candidate: LyricCandidate) =>
			window.vvplayer.lyrics.selectCandidate({ uniqueKey, candidate }),
		onSuccess: onSelect,
	})

	const busy = search.isPending || select.isPending
	const error = select.error ?? search.error

	return (
		<DesktopDialog
			title='搜索歌词'
			onClose={onClose}
			busy={busy}
		>
			<form
				className='stage-toolbar'
				onSubmit={(event) => {
					event.preventDefault()
					select.reset()
					search.mutate({ keyword: text.trim(), provider })
				}}
			>
				<input
					className='stage-input'
					aria-label='歌词关键词'
					value={text}
					required
					onChange={(event) => setText(event.currentTarget.value)}
				/>
				<select
					className='stage-input'
					aria-label='歌词来源'
					value={provider}
					onChange={(event) => {
						const selected = PROVIDERS.find(
							({ id }) => id === event.currentTarget.value,
						)

						if (selected) setProvider(selected.id)
					}}
				>
					{PROVIDERS.map(({ id, name }) => (
						<option
							key={id}
							value={id}
						>
							{name}
						</option>
					))}
				</select>
				<button
					className='button primary'
					disabled={busy || !text.trim()}
				>
					{search.isPending && <Spinner />} 搜索
				</button>
			</form>
			{error && (
				<p
					className='playback-error'
					role='alert'
				>
					{error.message}
				</p>
			)}
			{search.data?.length === 0 && (
				<p className='feed-status'>没有匹配的歌词</p>
			)}
			<ul className='dialog-list'>
				{search.data?.map((candidate) => (
					<li key={candidate.provider + ':' + candidate.id}>
						<button
							type='button'
							className='collection-entry'
							disabled={busy}
							onClick={() => select.mutate(candidate)}
						>
							<span className='collection-copy'>
								<strong>{candidate.title}</strong>
								<small>
									{[candidate.artist, candidate.album]
										.filter(Boolean)
										.join(' · ')}
								</small>
							</span>
							<span className='badge'>
								{PROVIDERS.find(({ id }) => id === candidate.provider)?.name}
							</span>
							<small>{formatDuration(candidate.duration)}</small>
						</button>
					</li>
				))}
			</ul>
		</DesktopDialog>
	)
}

interface LyricEditorProps {
	uniqueKey: string
	lyrics?: ParsedLyrics
	onSave: (lyrics: ParsedLyrics) => Promise<void>
	onReset: () => Promise<void>
	onClose: () => void
}

export function LyricEditorDialog({
	uniqueKey,
	lyrics,
	onSave,
	onReset,
	onClose,
}: LyricEditorProps) {
	const [rawOriginal, setOriginal] = useState(lyrics?.rawOriginal ?? '')
	const [rawTranslated, setTranslated] = useState(lyrics?.rawTranslated ?? '')
	const [offsetMs, setOffset] = useState(lyrics?.offsetMs ?? 0)

	const save = useMutation({
		mutationFn: (params: IpcArgs<'lyrics:saveOverride'>[0]) =>
			window.vvplayer.lyrics.saveOverride(params),
		onSuccess: onSave,
	})

	const reset = useMutation({ mutationFn: onReset, onSuccess: onClose })
	const busy = save.isPending || reset.isPending
	const error = save.error ?? reset.error

	return (
		<DesktopDialog
			title='编辑歌词'
			onClose={onClose}
			busy={busy}
		>
			<form
				className='stage-form'
				onSubmit={(event) => {
					event.preventDefault()
					reset.reset()
					save.mutate({ uniqueKey, rawOriginal, rawTranslated, offsetMs })
				}}
			>
				<label>
					原文
					<textarea
						className='stage-input'
						rows={8}
						required
						value={rawOriginal}
						onChange={(event) => setOriginal(event.currentTarget.value)}
					/>
				</label>
				<label>
					译文
					<textarea
						className='stage-input'
						rows={5}
						value={rawTranslated}
						onChange={(event) => setTranslated(event.currentTarget.value)}
					/>
				</label>
				<label>
					偏移（ms）
					<input
						className='stage-input'
						type='number'
						required
						step={1}
						value={Number.isFinite(offsetMs) ? offsetMs : ''}
						onChange={(event) => setOffset(event.currentTarget.valueAsNumber)}
					/>
				</label>
				{error && (
					<p
						className='playback-error'
						role='alert'
					>
						{error.message}
					</p>
				)}
				<div className='dialog-actions'>
					<button
						type='button'
						className='button'
						disabled={busy}
						onClick={() => {
							save.reset()
							reset.mutate()
						}}
					>
						恢复自动匹配
					</button>
					<button
						className='button primary'
						disabled={
							busy || !rawOriginal.trim() || !Number.isSafeInteger(offsetMs)
						}
					>
						{busy && <Spinner />} 保存
					</button>
				</div>
			</form>
		</DesktopDialog>
	)
}
