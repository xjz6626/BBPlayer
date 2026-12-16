import type { UnifiedTrack } from '@bbplayer/vv-core'
import { Check, Download } from 'lucide-react'

import { IconButton, Spinner } from '@/components/Controls'
import {
	useCachedKeys,
	useDownloadTrack,
	useDownloadTracks,
} from '@/hooks/useOfflineCache'

export function OfflineTrackAction({ track }: { track: UnifiedTrack }) {
	const cached = useCachedKeys()?.has(track.uniqueKey)
	const { mutate, isPending } = useDownloadTrack()

	if (cached)
		return (
			<span className='badge cached-badge'>
				<Check /> 已缓存
			</span>
		)

	return (
		<IconButton
			label='离线下载'
			disabled={isPending}
			onClick={() => mutate(track)}
		>
			{isPending ? <Spinner /> : <Download />}
		</IconButton>
	)
}

export function OfflineCollectionAction({
	tracks,
}: {
	tracks: UnifiedTrack[]
}) {
	const keys = useCachedKeys()
	const { mutate, isPending } = useDownloadTracks()

	const cached =
		tracks.length > 0 && tracks.every(({ uniqueKey }) => keys?.has(uniqueKey))

	return (
		<button
			type='button'
			className='button'
			disabled={!tracks.length || cached || isPending}
			onClick={() => mutate(tracks)}
		>
			{isPending ? <Spinner /> : cached ? <Check /> : <Download />}
			{cached ? '全部已缓存' : isPending ? '正在缓存' : '批量离线下载'}
		</button>
	)
}
