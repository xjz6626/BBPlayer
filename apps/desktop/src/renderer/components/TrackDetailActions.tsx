import type { UnifiedTrack } from '@bbplayer/vv-core'
import { FolderPlus, MessageCircle, Rows3 } from 'lucide-react'

import { IconButton } from '@/components/Controls'
import {
	openAddToPlaylist,
	openBiliPages,
	openNowPlaying,
} from '@/stores/useDesktopViews'

export function PlaylistAndPartsActions({ track }: { track: UnifiedTrack }) {
	const bvid = track.bilibiliTrack?.bilibiliMetadata.bvid

	return (
		<>
			<IconButton
				label='添加到歌单'
				onClick={() => openAddToPlaylist([track])}
			>
				<FolderPlus />
			</IconButton>
			{bvid && (
				<IconButton
					label='查看 B 站分 P'
					onClick={() => openBiliPages(bvid)}
				>
					<Rows3 />
				</IconButton>
			)}
		</>
	)
}

export function TrackDetailActions({ track }: { track: UnifiedTrack }) {
	return (
		<>
			<IconButton
				label='查看歌词'
				onClick={() => openNowPlaying('lyrics', track)}
			>
				<span className='lyric-button-label'>词</span>
			</IconButton>
			<IconButton
				label='查看评论'
				onClick={() => openNowPlaying('comments', track)}
			>
				<MessageCircle />
			</IconButton>
			<PlaylistAndPartsActions track={track} />
		</>
	)
}
