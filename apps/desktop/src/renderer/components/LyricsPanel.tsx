import type { UnifiedTrack } from '@bbplayer/vv-core'
import type { OverlayState, ParsedLyrics } from '@shared/ipc'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'

import { FeedStatus } from '@/components/Controls'
import { LyricEditorDialog, LyricSearchDialog } from '@/components/LyricDialogs'
import { LyricWords } from '@/components/LyricWords'
import { OverlayControls } from '@/components/OverlayControls'
import {
	activeLineIndex,
	EMPTY_LYRICS,
	lyricsQuery,
	lyricTime,
} from '@/hooks/useLyrics'
import {
	playerStore,
	selectCurrentTrack,
	usePlayerStore,
} from '@/stores/usePlayerStore'

const OFFSET_STEPS = [-500, -100, 100, 500]

interface LyricsPanelProps {
	track: UnifiedTrack
	seek: (time: number) => void
	overlay: OverlayState | null
}

export function LyricsPanel({ track, seek, overlay }: LyricsPanelProps) {
	const { uniqueKey } = track
	const queryClient = useQueryClient()

	const {
		data: lyrics,
		isPending,
		error,
		refetch,
	} = useQuery(lyricsQuery(track))

	const playingTrack = usePlayerStore(
		(state) => selectCurrentTrack(state)?.uniqueKey === uniqueKey,
	)

	const currentTime = usePlayerStore((state) =>
		selectCurrentTrack(state)?.uniqueKey === uniqueKey ? state.currentTime : 0,
	)

	const [translation, setTranslation] = useState(true)
	const [romanization, setRomanization] = useState(false)
	const [dialog, setDialog] = useState<'search' | 'edit' | null>(null)
	const viewport = useRef<HTMLDivElement>(null)
	const activeRow = useRef<HTMLButtonElement>(null)
	const lines = lyrics?.lines ?? EMPTY_LYRICS
	const offset = lyrics?.offsetMs ?? 0
	const timeMs = lyricTime(currentTime, lyrics)
	const active = playingTrack ? activeLineIndex(lines, timeMs) : -1
	const queryKey = ['lyrics', uniqueKey]

	const adjust = useMutation({
		mutationFn: (offsetMs: number) =>
			window.vvplayer.lyrics.setOffset({ uniqueKey, offsetMs }),
		onSuccess: (_result, offsetMs) => {
			queryClient.setQueriesData<ParsedLyrics>(
				{ queryKey },
				(current) => current && { ...current, offsetMs },
			)
		},
	})

	useEffect(() => {
		const container = viewport.current
		const row = activeRow.current

		if (container && row)
			container.scrollTo({
				top: row.offsetTop - (container.clientHeight - row.offsetHeight) / 2,
				behavior: matchMedia('(prefers-reduced-motion: reduce)').matches
					? 'instant'
					: 'smooth',
			})
	}, [active, lines])

	async function saveLyrics(result: ParsedLyrics) {
		await queryClient.cancelQueries({ queryKey })

		adjust.reset()
		queryClient.setQueriesData<ParsedLyrics>({ queryKey }, result)
		setDialog(null)
	}

	function seekToLine(startTime: number) {
		if (!playingTrack || playerStore.getState().streamError)
			playerStore.getState().playTrack(track)

		seek((startTime - offset) / 1000)
	}

	return (
		<div className='lyrics-panel'>
			<div
				className='lyrics-content'
				ref={viewport}
			>
				<FeedStatus
					busy={isPending}
					error={error}
					onRetry={() => void refetch()}
					empty={Boolean(lyrics && !lines.length && !lyrics.plainText)}
					emptyMessage='暂无歌词'
				/>
				{lines.length ? (
					<ol className='lyric-lines'>
						{lines.map((line, index) => (
							<li
								key={line.startTime + ':' + line.endTime + ':' + line.content}
							>
								<button
									type='button'
									className='lyric-line'
									ref={index === active ? activeRow : undefined}
									aria-current={index === active ? 'true' : undefined}
									data-distance={
										active < 0
											? undefined
											: Math.min(3, Math.abs(index - active))
									}
									onClick={() => seekToLine(line.startTime)}
								>
									<span className='lyric-original'>
										{lyrics?.isWordByWord && index === active ? (
											<LyricWords
												line={line}
												timeMs={timeMs}
											/>
										) : (
											line.content
										)}
									</span>
									{translation && line.translation && (
										<small>{line.translation}</small>
									)}
									{romanization && line.romaji && <small>{line.romaji}</small>}
								</button>
							</li>
						))}
					</ol>
				) : (
					lyrics?.plainText && <p className='lyric-plain'>{lyrics.plainText}</p>
				)}
			</div>
			<div className='lyrics-settings'>
				<div className='stage-toolbar'>
					{OFFSET_STEPS.slice(0, 2).map((step) => (
						<button
							type='button'
							className='button'
							key={step}
							disabled={adjust.isPending || !lyrics}
							onClick={() => adjust.mutate(offset + step)}
						>
							{step}ms
						</button>
					))}
					<output
						className='badge lyric-offset'
						aria-label='歌词偏移'
					>
						{offset > 0 ? '+' : ''}
						{offset}ms
					</output>
					{OFFSET_STEPS.slice(2).map((step) => (
						<button
							type='button'
							className='button'
							key={step}
							disabled={adjust.isPending || !lyrics}
							onClick={() => adjust.mutate(offset + step)}
						>
							+{step}ms
						</button>
					))}
					<button
						type='button'
						className='button'
						disabled={adjust.isPending || !offset}
						onClick={() => adjust.mutate(0)}
					>
						重置偏移
					</button>
				</div>
				<div className='stage-toolbar'>
					<label>
						<input
							type='checkbox'
							checked={translation}
							onChange={(event) => setTranslation(event.currentTarget.checked)}
						/>
						译文
					</label>
					<label>
						<input
							type='checkbox'
							checked={romanization}
							onChange={(event) => setRomanization(event.currentTarget.checked)}
						/>
						罗马音
					</label>
					<button
						type='button'
						className='button'
						disabled={adjust.isPending}
						onClick={() => setDialog('search')}
					>
						搜索歌词
					</button>
					<button
						type='button'
						className='button'
						disabled={adjust.isPending || isPending}
						onClick={() => setDialog('edit')}
					>
						编辑歌词
					</button>
				</div>
				{adjust.error && (
					<p
						className='playback-error'
						role='alert'
					>
						{adjust.error.message}
					</p>
				)}
				<OverlayControls config={overlay} />
			</div>
			{dialog === 'search' && (
				<LyricSearchDialog
					uniqueKey={uniqueKey}
					keyword={lyrics?.keywordUsed || track.title}
					onSelect={saveLyrics}
					onClose={() => setDialog(null)}
				/>
			)}
			{dialog === 'edit' && (
				<LyricEditorDialog
					uniqueKey={uniqueKey}
					lyrics={lyrics}
					onSave={saveLyrics}
					onReset={async () => {
						await window.vvplayer.lyrics.resetOverride(uniqueKey)
						await queryClient.invalidateQueries({ queryKey })
					}}
					onClose={() => setDialog(null)}
				/>
			)}
		</div>
	)
}
