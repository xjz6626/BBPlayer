import { useQuery } from '@tanstack/react-query'
import { Play } from 'lucide-react'

import { FeedStatus } from '@/components/Controls'
import { DesktopDialog } from '@/components/DesktopDialog'
import { playerStore } from '@/stores/usePlayerStore'
import { formatDuration } from '@/utils/format'

interface BiliPagesModalProps {
	bvid: string
	onClose: () => void
}

export function BiliPagesModal({ bvid, onClose }: BiliPagesModalProps) {
	const {
		data: pages,
		isPending,
		error,
		refetch,
	} = useQuery({
		queryKey: ['bili-video-pages', bvid],
		queryFn: () => window.vvplayer.library.getBiliVideoPages(bvid),
	})

	return (
		<DesktopDialog
			title='B 站分 P'
			onClose={onClose}
		>
			<FeedStatus
				busy={isPending}
				error={error}
				onRetry={() => void refetch()}
				empty={!pages?.length}
				emptyMessage='暂无分 P'
			/>
			<ol className='dialog-list'>
				{pages?.map(({ cid, page, part, track }) => (
					<li key={cid}>
						<button
							type='button'
							className='collection-entry'
							onClick={() => {
								playerStore.getState().playTrack(track)
								onClose()
							}}
						>
							<span className='badge'>P{page}</span>
							<span className='collection-copy'>
								<strong>{part}</strong>
							</span>
							<small>{formatDuration(track.duration)}</small>
							<Play />
						</button>
					</li>
				))}
			</ol>
			<div className='dialog-actions'>
				<button
					type='button'
					className='button primary'
					disabled={!pages?.length}
					onClick={() => {
						if (!pages?.length) return
						playerStore.getState().playQueue(pages.map(({ track }) => track))
						onClose()
					}}
				>
					<Play /> 播放全部
				</button>
			</div>
		</DesktopDialog>
	)
}
