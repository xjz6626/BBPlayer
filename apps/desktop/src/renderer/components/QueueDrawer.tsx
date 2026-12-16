import {
	ChevronDown,
	ChevronUp,
	Heart,
	ListMusic,
	Play,
	Trash2,
	X,
} from 'lucide-react'

import { IconButton, Spinner } from '@/components/Controls'
import { CoverImage } from '@/components/CoverImage'
import {
	OfflineCollectionAction,
	OfflineTrackAction,
} from '@/components/OfflineActions'
import { PlayingIndicator, SourceBadge } from '@/components/TrackRow'
import { favoriteSummary, useSmartFavorite } from '@/hooks/useTrackActions'
import { playerStore, usePlayerStore } from '@/stores/usePlayerStore'
import { errorMessage } from '@/utils/format'

export function QueueDrawer() {
	const open = usePlayerStore((state) => state.isQueueOpen)
	const queue = usePlayerStore((state) => state.queue)
	const currentIndex = usePlayerStore((state) => state.currentIndex)
	const isPlaying = usePlayerStore((state) => state.isPlaying)

	const { toggleQueue, playIndex, moveInQueue, removeFromQueue, clearQueue } =
		playerStore.getState()

	const favorite = useSmartFavorite()

	if (!open) return null

	return (
		<aside
			id='playback-queue'
			className='queue-drawer glass'
			aria-label='播放队列'
		>
			<div className='section-heading'>
				<h2>
					<ListMusic /> 播放队列 <span className='count'>{queue.length}</span>
				</h2>
				<div className='section-actions'>
					<IconButton
						label='清空队列'
						disabled={!queue.length}
						onClick={clearQueue}
					>
						<Trash2 />
					</IconButton>
					<IconButton
						label='关闭队列'
						onClick={toggleQueue}
					>
						<X />
					</IconButton>
				</div>
			</div>
			<div className='queue-cta'>
				<button
					type='button'
					className='button primary queue-favorite'
					disabled={!queue.length || favorite.isPending}
					onClick={() => favorite.mutate(queue)}
				>
					{favorite.isPending ? <Spinner /> : <Heart />}
					{favorite.isPending ? '正在收藏队列' : '一键智能收藏队列'}
				</button>
				<OfflineCollectionAction tracks={queue} />
			</div>
			{favorite.data && (
				<div
					className='favorite-summary'
					role='status'
				>
					{favoriteSummary(favorite.data)}
					{favorite.data.failures.length > 0 && (
						<ul>
							{favorite.data.failures
								.slice(0, 3)
								.map(({ uniqueKey, message }) => (
									<li key={uniqueKey}>{message}</li>
								))}
						</ul>
					)}
				</div>
			)}
			{favorite.error && (
				<p
					className='favorite-summary'
					role='alert'
				>
					{errorMessage(favorite.error)}
				</p>
			)}
			{queue.length ? (
				<ul className='queue-list'>
					{queue.map((track, index) => {
						const active = currentIndex === index

						return (
							<li
								key={track.uniqueKey}
								data-active={active}
							>
								<button
									type='button'
									className='queue-track'
									aria-label={'播放 ' + track.title}
									aria-current={active ? 'true' : undefined}
									onClick={() => playIndex(index)}
								>
									<CoverImage url={track.coverUrl} />
									<span className='queue-copy'>
										<strong>{track.title}</strong>
										<span>
											<SourceBadge source={track.source} /> {track.artistName}
										</span>
									</span>
									{active &&
										(isPlaying ? (
											<PlayingIndicator />
										) : (
											<Play className='queue-active-icon' />
										))}
								</button>
								<IconButton
									label={'上移 · ' + track.title}
									disabled={index === 0}
									onClick={() => moveInQueue(index, index - 1)}
								>
									<ChevronUp />
								</IconButton>
								<IconButton
									label={'下移 · ' + track.title}
									disabled={index === queue.length - 1}
									onClick={() => moveInQueue(index, index + 1)}
								>
									<ChevronDown />
								</IconButton>
								<OfflineTrackAction track={track} />
								<IconButton
									label={'移除 ' + track.title}
									onClick={() => removeFromQueue(index)}
								>
									<X />
								</IconButton>
							</li>
						)
					})}
				</ul>
			) : (
				<div className='feed-status'>播放队列为空</div>
			)}
		</aside>
	)
}
