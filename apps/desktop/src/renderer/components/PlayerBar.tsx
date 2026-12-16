import type { OverlayState } from '@shared/ipc'
import {
	Heart,
	ListMusic,
	Pause,
	Play,
	Repeat,
	Repeat1,
	Shuffle,
	SkipBack,
	SkipForward,
	Volume2,
	VolumeX,
} from 'lucide-react'
import type { CSSProperties } from 'react'

import { IconButton, Spinner } from '@/components/Controls'
import { CoverImage } from '@/components/CoverImage'
import { OverlayLock, OverlayToggle } from '@/components/OverlayControls'
import { TrackDetailActions } from '@/components/TrackDetailActions'
import { SourceBadge } from '@/components/TrackRow'
import { useSmartFavorite } from '@/hooks/useTrackActions'
import { openNowPlaying } from '@/stores/useDesktopViews'
import {
	PLAYBACK_RATES,
	selectCurrentTrack,
	playerStore,
	usePlayerStore,
} from '@/stores/usePlayerStore'
import { formatDuration } from '@/utils/format'
import { classifyPlaybackError } from '@/utils/playbackError'

const REPEAT_MODES = {
	list: { icon: Repeat, label: '列表循环' },
	one: { icon: Repeat1, label: '单曲循环' },
	shuffle: { icon: Shuffle, label: '随机播放' },
}

function Timeline({ seek }: { seek: (time: number) => void }) {
	const currentTime = usePlayerStore((state) => state.currentTime)
	const duration = usePlayerStore((state) => state.duration)

	const disabled = usePlayerStore(
		(state) =>
			!selectCurrentTrack(state) ||
			state.isLoadingStream ||
			Boolean(state.streamError),
	)

	const progress: CSSProperties & { '--progress': string } = {
		'--progress':
			(duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0) + '%',
	}

	return (
		<div className='timeline'>
			<span>{formatDuration(currentTime)}</span>
			<input
				type='range'
				className='range'
				aria-label='播放进度'
				aria-valuetext={
					formatDuration(currentTime) + ' / ' + formatDuration(duration)
				}
				min={0}
				max={duration || 1}
				step={0.1}
				value={currentTime}
				style={progress}
				disabled={disabled || duration <= 0}
				onChange={(event) => seek(event.currentTarget.valueAsNumber)}
			/>
			<span>{formatDuration(duration)}</span>
		</div>
	)
}

interface PlayerBarProps {
	seek: (time: number) => void
	overlay: OverlayState | null
}

export function PlayerBar({ seek, overlay }: PlayerBarProps) {
	const track = usePlayerStore(selectCurrentTrack)
	const isPlaying = usePlayerStore((state) => state.isPlaying)
	const loading = usePlayerStore((state) => state.isLoadingStream)
	const streamError = usePlayerStore((state) => state.streamError)
	const repeatMode = usePlayerStore((state) => state.repeatMode)
	const playbackRate = usePlayerStore((state) => state.playbackRate)
	const volume = usePlayerStore((state) => state.volume)
	const isMuted = usePlayerStore((state) => state.isMuted)
	const queueSize = usePlayerStore((state) => state.queue.length)
	const isQueueOpen = usePlayerStore((state) => state.isQueueOpen)

	const errorGuidance =
		streamError && track
			? classifyPlaybackError(track.source, streamError)
			: null

	const {
		cycleRepeatMode,
		prev,
		togglePlay,
		next,
		setPlaybackRate,
		toggleMute,
		setVolume,
		toggleQueue,
	} = playerStore.getState()

	const { icon: RepeatIcon, label: repeatLabel } = REPEAT_MODES[repeatMode]
	const favorite = useSmartFavorite()

	const volumeProgress: CSSProperties & { '--progress': string } = {
		'--progress': (isMuted ? 0 : volume * 100) + '%',
	}

	return (
		<footer
			className='player-bar glass'
			aria-label='播放器'
		>
			<div className='player-track'>
				<button
					type='button'
					className='player-track-link'
					disabled={!track}
					aria-label='打开正在播放'
					onClick={() => openNowPlaying('lyrics')}
				>
					<CoverImage
						url={track?.coverUrl}
						className='player-cover'
						eager
					/>
					<span className='player-track-copy'>
						<strong title={track?.title}>{track?.title ?? '暂无播放'}</strong>
						<span className='player-artist'>
							{track && <SourceBadge source={track.source} />}
							<span
								className={errorGuidance ? 'playback-error' : ''}
								title={
									errorGuidance
										? errorGuidance.actionHint +
											' (' +
											errorGuidance.rawMessage +
											')'
										: track?.artistName
								}
							>
								{errorGuidance
									? errorGuidance.summary + ' · 点击播放键重试'
									: track?.artistName}
							</span>
						</span>
					</span>
				</button>
				{track && (
					<IconButton
						label='智能收藏当前歌曲'
						disabled={favorite.isPending}
						onClick={() => favorite.mutate([track])}
					>
						{favorite.isPending ? <Spinner /> : <Heart />}
					</IconButton>
				)}
			</div>
			<div className='player-transport'>
				<div className='transport-buttons'>
					<IconButton
						label={'切换循环模式 · ' + repeatLabel}
						className={repeatMode === 'list' ? '' : 'accent-button'}
						onClick={cycleRepeatMode}
					>
						<RepeatIcon />
					</IconButton>
					<IconButton
						label='上一首'
						disabled={!queueSize}
						onClick={prev}
					>
						<SkipBack />
					</IconButton>
					<IconButton
						label={streamError ? '重试播放' : isPlaying ? '暂停' : '播放'}
						className='main-play'
						disabled={!queueSize}
						aria-busy={loading}
						onClick={togglePlay}
					>
						{loading ? <Spinner /> : isPlaying ? <Pause /> : <Play />}
					</IconButton>
					<IconButton
						label='下一首'
						disabled={!queueSize}
						onClick={next}
					>
						<SkipForward />
					</IconButton>
				</div>
				<Timeline seek={seek} />
			</div>
			<div className='player-options'>
				{track && <TrackDetailActions track={track} />}
				<OverlayToggle config={overlay} />
				{overlay?.visible && <OverlayLock config={overlay} />}

				<select
					aria-label='播放速度'
					value={playbackRate}
					onChange={(event) => {
						const rate = PLAYBACK_RATES.find(
							(value) => String(value) === event.currentTarget.value,
						)

						if (rate !== undefined) setPlaybackRate(rate)
					}}
				>
					{PLAYBACK_RATES.map((rate) => (
						<option
							key={rate}
							value={rate}
						>
							{Number.isInteger(rate) ? rate.toFixed(1) : rate}x
						</option>
					))}
				</select>
				<div className='volume-controls'>
					<IconButton
						label={isMuted ? '取消静音' : '静音'}
						onClick={toggleMute}
					>
						{isMuted || volume === 0 ? <VolumeX /> : <Volume2 />}
					</IconButton>
					<input
						type='range'
						className='range'
						aria-label='音量'
						min={0}
						max={1}
						step={0.01}
						value={isMuted ? 0 : volume}
						style={volumeProgress}
						onChange={(event) => setVolume(event.currentTarget.valueAsNumber)}
					/>
				</div>
				<IconButton
					label={'播放队列 · ' + queueSize + ' 首'}
					aria-expanded={isQueueOpen}
					aria-controls={isQueueOpen ? 'playback-queue' : undefined}
					className='queue-toggle'
					onClick={toggleQueue}
				>
					<ListMusic />
					<span>{queueSize}</span>
				</IconButton>
			</div>
		</footer>
	)
}
