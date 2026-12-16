import type { UnifiedTrack } from '@bbplayer/vv-core'
import type { SubtitleCue } from '@shared/ipc'
import {
	skipToken,
	useMutation,
	useQuery,
	useQueryClient,
} from '@tanstack/react-query'
import { Download, Music2 } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'

import { FeedStatus, Spinner } from '@/components/Controls'
import { lyricsQuery } from '@/hooks/useLyrics'
import {
	playerStore,
	selectCurrentTrack,
	usePlayerStore,
} from '@/stores/usePlayerStore'
import { errorMessage, formatDuration } from '@/utils/format'

interface SubtitlesPanelProps {
	track: UnifiedTrack
	seek: (time: number) => void
	onApply: () => void
}

function activeSubtitle(cues: SubtitleCue[], time: number) {
	for (let index = cues.length - 1; index >= 0; index--) {
		const cue = cues[index]

		if (cue.from <= time && time < cue.to) return cue
	}
}

export function SubtitlesPanel({ track, seek, onApply }: SubtitlesPanelProps) {
	const queryClient = useQueryClient()
	const [selectedId, setSelectedId] = useState<string | null>(null)
	const activeCue = useRef<HTMLButtonElement>(null)

	const bridge = window.vvplayer

	const available = useQuery({
		queryKey: ['subtitles', track],
		queryFn:
			track.source === 'bilibili'
				? () => bridge.subtitles.getBiliSubtitles(track)
				: skipToken,
	})

	const id = selectedId ?? available.data?.activeTrackId

	const url =
		id === available.data?.activeTrackId
			? undefined
			: available.data?.tracks.find((option) => option.id === id)?.url

	const language = useQuery({
		queryKey: ['subtitle-language', url],
		queryFn: url
			? () => bridge.subtitles.loadBiliSubtitleTrack(url)
			: skipToken,
	})

	const subtitles = url ? language.data : available.data

	const cues = useMemo(() => {
		const unique = new Map<string, SubtitleCue>()

		for (const cue of subtitles?.cues ?? []) {
			unique.set(`${cue.from}-${cue.to}-${cue.content}`, cue)
		}

		return [...unique.values()]
	}, [subtitles?.cues])

	const lrc = subtitles?.lrc ?? ''

	const active = usePlayerStore((state) =>
		selectCurrentTrack(state)?.uniqueKey === track.uniqueKey
			? activeSubtitle(cues, state.currentTime)
			: undefined,
	)

	useEffect(() => {
		activeCue.current?.scrollIntoView({ block: 'center', inline: 'nearest' })
	}, [active])

	const exportLrc = useMutation({
		mutationFn: (lrcContent: string) =>
			bridge.subtitles.exportLrc({
				defaultFileName: track.title.replace(/[<>:"/\\|?*]/g, '_') + '.lrc',
				lrcContent,
			}),
		onSuccess: ({ saved }) => {
			if (saved) playerStore.getState().pushToast('字幕已导出', 'success')
		},
	})

	const apply = useMutation({
		mutationFn: (rawOriginal: string) =>
			bridge.lyrics.saveOverride({
				uniqueKey: track.uniqueKey,
				rawOriginal,
				offsetMs: 0,
			}),
		onSuccess: async (lyrics) => {
			await queryClient.cancelQueries({ queryKey: ['lyrics', track.uniqueKey] })
			queryClient.setQueryData(lyricsQuery(track).queryKey, lyrics)
			await queryClient.invalidateQueries({
				queryKey: ['lyrics', track.uniqueKey],
			})
			playerStore.getState().pushToast('已应用为当前歌词', 'success')
		},
	})

	if (track.source !== 'bilibili')
		return (
			<p className='feed-status'>
				YouTube Music 曲目暂无可用字幕，可以在歌词标签查看歌词。
			</p>
		)

	const query = !available.data || !url ? available : language
	const error = exportLrc.error ?? apply.error

	return (
		<section
			className='subtitles-panel'
			aria-label='B 站字幕'
		>
			{Boolean(available.data?.tracks.length) && (
				<div className='stage-toolbar'>
					<select
						className='stage-input'
						aria-label='字幕语言'
						value={id ?? ''}
						onChange={(event) => setSelectedId(event.currentTarget.value)}
					>
						{available.data?.tracks.map((option) => (
							<option
								key={option.id}
								value={option.id}
							>
								{option.label || option.language}
							</option>
						))}
					</select>
					<button
						type='button'
						className='button'
						disabled={!lrc || exportLrc.isPending}
						onClick={() => exportLrc.mutate(lrc)}
					>
						{exportLrc.isPending ? <Spinner /> : <Download />} 导出 .lrc
					</button>
					<button
						type='button'
						className='button'
						disabled={!lrc || apply.isPending}
						onClick={() => apply.mutate(lrc, { onSuccess: onApply })}
					>
						{apply.isPending ? <Spinner /> : <Music2 />} 应用为当前歌词
					</button>
				</div>
			)}
			{error && (
				<p
					className='playback-error'
					role='alert'
				>
					{errorMessage(error)}
				</p>
			)}
			<FeedStatus
				busy={query.isPending}
				error={query.error}
				onRetry={() => void query.refetch()}
				empty={!subtitles?.cues.length}
				emptyMessage='该视频暂无可用字幕'
			/>
			{Boolean(subtitles?.cues.length) && (
				<ol className='subtitle-cues'>
					{cues.map((cue) => (
						<li key={`${cue.from}-${cue.to}-${cue.content}`}>
							<button
								ref={cue === active ? activeCue : undefined}
								type='button'
								className='lyric-line subtitle-cue'
								aria-current={cue === active ? 'true' : undefined}
								onClick={() => {
									const state = playerStore.getState()

									if (selectCurrentTrack(state)?.uniqueKey !== track.uniqueKey)
										state.playTrack(track)
									seek(cue.from)
								}}
							>
								<time>{formatDuration(cue.from)}</time>
								<span>{cue.content}</span>
							</button>
						</li>
					))}
				</ol>
			)}
		</section>
	)
}
