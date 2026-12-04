import type { YouTubeMusicSong } from '@bbplayer/orpheus'

import { artistService } from '@/lib/services/artistService'
import { trackService } from '@/lib/services/trackService'
import { resolveYouTubeImageUrl } from '@/utils/imageUrl'

/** Persist metadata before queueing so current-track lookup, history and playlists work. */
export async function saveYouTubeSong(song: YouTubeMusicSong) {
	const artist = await artistService.findOrCreateArtist({
		name: song.artistName || '未知歌手',
		source: 'youtube',
		remoteId: song.artistUrl || `name:${song.artistName || 'unknown'}`,
	})

	if (artist.isErr()) throw artist.error

	const track = await trackService.findOrCreateTrack({
		source: 'youtube',
		title: song.title,
		artistId: artist.value.id,
		coverUrl: resolveYouTubeImageUrl(song.coverUrl) ?? null,
		duration: song.duration,
		youtubeMetadata: { videoId: song.videoId },
	})

	if (track.isErr()) throw track.error

	return track.value
}
