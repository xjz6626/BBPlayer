import type { OverlayState } from '@shared/ipc'
import { useQuery } from '@tanstack/react-query'
import { FastForward, Heart, Rewind, RotateCcw, X } from 'lucide-react'
import { useEffect, useRef } from 'react'

import { CommentsPanel } from '@/components/CommentsPanel'
import { IconButton, Spinner } from '@/components/Controls'
import { CoverImage } from '@/components/CoverImage'
import { LyricsPanel } from '@/components/LyricsPanel'
import { OfflineTrackAction } from '@/components/OfflineActions'
import { OverlayToggle } from '@/components/OverlayControls'
import { SubtitlesPanel } from '@/components/SubtitlesPanel'
import { PlaylistAndPartsActions } from '@/components/TrackDetailActions'
import { SourceBadge } from '@/components/TrackRow'
import { resumePositionsQuery } from '@/hooks/useListeningData'
import { useSmartFavorite } from '@/hooks/useTrackActions'
import {
	closeNowPlaying,
	openNowPlaying,
	useDesktopViews,
} from '@/stores/useDesktopViews'
import {
	playerStore,
	selectCurrentTrack,
	usePlayerStore,
} from '@/stores/usePlayerStore'
import { SCENE_LABELS } from '@/utils/format'
import { classifyPlaybackError } from '@/utils/playbackError'

interface NowPlayingViewProps {
	seek: (time: number) => void
	seekRelative: (deltaSec: number) => void
	restartTrack: () => void
	overlay: OverlayState | null
}

export function NowPlayingView({
	seek,
	seekRelative,
	restartTrack,
	overlay,
}: NowPlayingViewProps) {
	const selection = useDesktopViews((state) => state.nowPlaying)
	const current = usePlayerStore(selectCurrentTrack)
	const track = selection?.preview ?? current
	const favorite = useSmartFavorite()
	const duration = usePlayerStore((state) => state.duration)
	const streamError = usePlayerStore((state) => state.streamError)
	const queueSize = usePlayerStore((state) => state.queue.length)

	const { data: resumePositions } = useQuery({
		...resumePositionsQuery,
		enabled: Boolean(selection && track),
	})

	const isCurrent = track?.uniqueKey === current?.uniqueKey

	const errorGuidance =
		isCurrent && streamError && track
			? classifyPlaybackError(track.source, streamError)
			: null

	const showPodcastControls =
		track &&
		((isCurrent ? duration : track.duration) >= 600 ||
			resumePositions?.some(({ uniqueKey }) => uniqueKey === track.uniqueKey))

	const close = useRef<HTMLButtonElement>(null)
	const open = Boolean(selection)

	useEffect(() => {
		if (!open) return
		const previous = document.activeElement
		close.current?.focus()

		return () => {
			if (previous instanceof HTMLElement) previous.focus()
		}
	}, [open])

	if (!selection) return null

	const scene = track && SCENE_LABELS[track.scene]
	const badges = track?.badges.filter((badge) => badge !== scene) ?? []

	return (
		<section
			className='now-playing'
			aria-label='正在播放'
			onKeyDown={(event) => {
				if (
					event.key === 'Escape' &&
					!event.defaultPrevented &&
					!document.querySelector('dialog[open]')
				)
					closeNowPlaying()
			}}
		>
			<div
				className='now-playing-backdrop'
				aria-hidden='true'
			>
				<CoverImage
					url={track?.coverUrl}
					className='now-playing-backdrop-art'
					eager
				/>
			</div>
			<div className='now-playing-stage'>
				<header className='now-playing-header'>
					<h1>正在播放</h1>
					<IconButton
						ref={close}
						label='关闭正在播放'
						onClick={closeNowPlaying}
					>
						<X />
					</IconButton>
				</header>
				{track ? (
					<div className='now-playing-grid'>
						<div className='now-playing-info'>
							<div className='now-playing-art'>
								<CoverImage
									url={track.coverUrl}
									className='now-playing-cover'
									eager
								/>
							</div>
							<div className='now-playing-meta'>
								<h2>{track.title}</h2>
								<p>{track.artistName}</p>
								<div className='stage-toolbar now-playing-badges'>
									<SourceBadge source={track.source} />
									<span className='badge'>{scene}</span>
									{badges.map((badge) => (
										<span
											className='badge'
											key={badge}
										>
											{badge}
										</span>
									))}
								</div>
								{errorGuidance && (
									<div
										role='alert'
										className='stage-card glass'
									>
										<strong className='playback-error'>
											{errorGuidance.summary}
										</strong>
										<p title={errorGuidance.rawMessage}>
											{errorGuidance.actionHint}
										</p>
										<div className='stage-toolbar'>
											<button
												type='button'
												className='button'
												onClick={() => playerStore.getState().togglePlay()}
											>
												重试播放
											</button>
											{queueSize > 1 && (
												<button
													type='button'
													className='button'
													onClick={() => playerStore.getState().next()}
												>
													下一首
												</button>
											)}
										</div>
									</div>
								)}
								<div className='stage-toolbar now-playing-actions'>
									<IconButton
										label='智能收藏'
										disabled={favorite.isPending}
										onClick={() => favorite.mutate([track])}
									>
										{favorite.isPending ? <Spinner /> : <Heart />}
									</IconButton>
									<OfflineTrackAction track={track} />
									<PlaylistAndPartsActions track={track} />
									<OverlayToggle config={overlay} />
								</div>
								{showPodcastControls && (
									<div
										className='stage-toolbar podcast-controls'
										role='group'
										aria-label='播客播放控制'
									>
										<button
											type='button'
											className='button'
											disabled={!isCurrent}
											onClick={() => seekRelative(-15)}
										>
											<Rewind aria-hidden='true' /> −15s
										</button>
										<button
											type='button'
											className='button'
											disabled={!isCurrent}
											onClick={restartTrack}
										>
											<RotateCcw aria-hidden='true' /> 从头播放
										</button>
										<button
											type='button'
											className='button'
											disabled={!isCurrent}
											onClick={() => seekRelative(15)}
										>
											+15s <FastForward aria-hidden='true' />
										</button>
									</div>
								)}
							</div>
						</div>
						<div className='now-playing-detail'>
							<div
								className='stage-tabs'
								role='group'
								aria-label='歌曲详情'
							>
								<button
									type='button'
									aria-pressed={selection.tab === 'lyrics'}
									onClick={() =>
										openNowPlaying('lyrics', selection.preview ?? undefined)
									}
								>
									歌词
								</button>
								<button
									type='button'
									aria-pressed={selection.tab === 'subtitles'}
									onClick={() =>
										openNowPlaying('subtitles', selection.preview ?? undefined)
									}
								>
									字幕
								</button>
								<button
									type='button'
									aria-pressed={selection.tab === 'comments'}
									onClick={() =>
										openNowPlaying('comments', selection.preview ?? undefined)
									}
								>
									评论区
								</button>
							</div>
							{selection.tab === 'lyrics' ? (
								<LyricsPanel
									key={track.uniqueKey}
									track={track}
									seek={seek}
									overlay={overlay}
								/>
							) : selection.tab === 'subtitles' ? (
								<SubtitlesPanel
									key={track.uniqueKey}
									track={track}
									seek={seek}
									onApply={() => openNowPlaying('lyrics', track)}
								/>
							) : (
								<CommentsPanel
									key={track.uniqueKey}
									track={track}
								/>
							)}
						</div>
					</div>
				) : (
					<p className='feed-status'>暂无播放</p>
				)}
			</div>
		</section>
	)
}
