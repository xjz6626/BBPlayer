import type { UnifiedMusicTrack } from '@/features/vv/types'
import type { ModalPropsMap } from '@/types/navigation'

export function unifiedPlaylistPayloads(
	items: readonly UnifiedMusicTrack[],
): ModalPropsMap['BatchAddTracksToLocalPlaylist']['payloads'] {
	return items.flatMap<
		ModalPropsMap['BatchAddTracksToLocalPlaylist']['payloads'][number]
	>((item) => {
		if (item.bilibiliTrack) {
			const track = item.bilibiliTrack

			return [
				{
					track: {
						source: 'bilibili',
						title: track.title,
						duration: track.duration,
						coverUrl: track.coverUrl,
						bilibiliMetadata: track.bilibiliMetadata,
					},
					artist: {
						name: item.artistName,
						source: 'bilibili',
						remoteId: item.artistId ?? track.artist?.remoteId,
						avatarUrl: item.artistAvatarUrl,
					},
				} satisfies ModalPropsMap['BatchAddTracksToLocalPlaylist']['payloads'][number],
			]
		}

		if (item.youtubeSong) {
			return [
				{
					track: {
						source: 'youtube',
						title: item.title,
						duration: item.duration,
						coverUrl: item.coverUrl,
						youtubeMetadata: { videoId: item.youtubeSong.videoId },
					},
					artist: {
						name: item.artistName,
						source: 'youtube',
						remoteId: item.youtubeSong.artistUrl || `name:${item.artistName}`,
						avatarUrl: item.artistAvatarUrl,
					},
				} satisfies ModalPropsMap['BatchAddTracksToLocalPlaylist']['payloads'][number],
			]
		}

		return []
	})
}
