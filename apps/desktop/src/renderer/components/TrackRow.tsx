import type { UnifiedTrack } from '@bbplayer/vv-core'
import { Heart, ListPlus, ListStart, Pause, Play, Radio } from 'lucide-react'
import type { ReactNode } from 'react'

import { IconButton, Spinner } from '@/components/Controls'
import { CoverImage } from '@/components/CoverImage'
import { OfflineTrackAction } from '@/components/OfflineActions'
import { TrackDetailActions } from '@/components/TrackDetailActions'
import { useSmartFavorite } from '@/hooks/useTrackActions'
import { openNowPlaying } from '@/stores/useDesktopViews'
import {
	selectCurrentTrack,
	playerStore,
	usePlayerStore,
} from '@/stores/usePlayerStore'
import { formatDuration, SCENE_LABELS, SOURCE_LABELS } from '@/utils/format'

const CATALOG_BADGES = new Set([...Object.values(SCENE_LABELS), 'MV'])

export function SourceBadge({ source }: { source: UnifiedTrack['source'] }) {
	return (
		<span className={'badge source-badge ' + source}>
			{SOURCE_LABELS[source]}
		</span>
	)
}

export function PlayingIndicator() {
	return (
		<span
			className='playing-indicator'
			aria-label='正在播放'
		>
			<i />
			<i />
			<i />
		</span>
	)
}

export interface SimilarRadioAction {
	start: (track: UnifiedTrack) => void
	busy: boolean
	pendingTrack?: UnifiedTrack
}

interface TrackRowProps {
	track: UnifiedTrack
	rank?: number
	similar: SimilarRadioAction
	compact?: boolean
	children?: ReactNode
}

export function TrackRow({
	track,
	rank,
	similar,
	compact,
	children,
}: TrackRowProps) {
	const active = usePlayerStore(
		(state) => selectCurrentTrack(state)?.uniqueKey === track.uniqueKey,
	)

	const playing = usePlayerStore(
		(state) =>
			state.isPlaying &&
			selectCurrentTrack(state)?.uniqueKey === track.uniqueKey,
	)

	const favorite = useSmartFavorite()

	const singerTags = track.badges
		.filter((tag) => !CATALOG_BADGES.has(tag))
		.slice(0, 2)

	const isStartingSimilar =
		similar.busy && similar.pendingTrack?.uniqueKey === track.uniqueKey

	function toggleTrack() {
		const { playTrack, togglePlay } = playerStore.getState()

		if (playing) togglePlay()
		else playTrack(track)
	}

	return (
		<li
			className='track-row'
			data-compact={compact || undefined}
			data-active={active}
			data-rank={rank}
		>
			{rank !== undefined && <span className='track-rank'>#{rank}</span>}
			<div className='track-art'>
				<CoverImage url={track.coverUrl} />
				<button
					type='button'
					className='track-art-play'
					aria-label={(playing ? '暂停 ' : '播放 ') + track.title}
					onClick={toggleTrack}
				>
					{playing ? <Pause /> : <Play />}
				</button>
			</div>
			<div className='track-copy'>
				<button
					type='button'
					className='track-title'
					onClick={toggleTrack}
					title={track.title}
				>
					{track.title}
				</button>
				<span
					className='track-artist'
					title={track.artistName}
				>
					{track.artistName}
				</span>
			</div>
			<div className='track-badges'>
				<SourceBadge source={track.source} />
				<span className='badge'>{SCENE_LABELS[track.scene]}</span>
				{singerTags.map((tag) => (
					<span
						key={tag}
						className='badge singer-badge'
					>
						{tag}
					</span>
				))}
			</div>
			<span className='track-duration'>
				{playing ? <PlayingIndicator /> : formatDuration(track.duration)}
			</span>
			<div className='track-actions'>
				{compact ? (
					<>
						<IconButton
							label={playing ? '暂停' : '播放'}
							onClick={toggleTrack}
						>
							{playing ? <Pause /> : <Play />}
						</IconButton>
						<IconButton
							label='智能收藏'
							disabled={favorite.isPending}
							onClick={() => favorite.mutate([track])}
						>
							{favorite.isPending ? <Spinner /> : <Heart />}
						</IconButton>
						<IconButton
							label='加入队列'
							onClick={() => playerStore.getState().appendToQueue(track)}
						>
							<ListPlus />
						</IconButton>
						<IconButton
							label='下一首播放'
							onClick={() => playerStore.getState().playNext(track)}
						>
							<ListStart />
						</IconButton>
						<IconButton
							label='查看歌词'
							onClick={() => openNowPlaying('lyrics', track)}
						>
							<span className='lyric-button-label'>词</span>
						</IconButton>
					</>
				) : (
					<>
						<OfflineTrackAction track={track} />
						<TrackDetailActions track={track} />
						<IconButton
							label='加入队列'
							onClick={() => playerStore.getState().appendToQueue(track)}
						>
							<ListPlus />
						</IconButton>
						<IconButton
							label='下一首播放'
							onClick={() => playerStore.getState().playNext(track)}
						>
							<ListStart />
						</IconButton>
						<IconButton
							label='相似电台'
							disabled={similar.busy}
							onClick={() => similar.start(track)}
						>
							{isStartingSimilar ? <Spinner /> : <Radio />}
						</IconButton>
						<IconButton
							label='智能收藏'
							disabled={favorite.isPending}
							onClick={() => favorite.mutate([track])}
						>
							{favorite.isPending ? <Spinner /> : <Heart />}
						</IconButton>
						{children}
					</>
				)}
			</div>
		</li>
	)
}

interface TrackListProps {
	tracks: UnifiedTrack[]
	similar: SimilarRadioAction
}

export function TrackList({ tracks, similar }: TrackListProps) {
	return (
		<ul className='track-list'>
			{tracks.map((track) => (
				<TrackRow
					key={track.uniqueKey}
					track={track}
					similar={similar}
				/>
			))}
		</ul>
	)
}
