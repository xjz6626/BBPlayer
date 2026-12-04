import type { YouTubeSongItem } from '@/features/youtube/types'
import type { Artist, Track, YouTubeTrack } from '@/types/core/media'

export function extractYouTubeChannelId(
	remoteId?: string | null,
): string | null {
	return remoteId?.match(/(?:channel\/)?(UC[A-Za-z0-9_-]+)/)?.[1] ?? null
}

type ArtistTarget =
	| { pathname: '/playlist/remote/uploader/[mid]'; params: { mid: string } }
	| {
			pathname: '/youtube-music'
			params: { kind: 'artist'; browseId: string; title: string }
	  }
	| {
			pathname: '/playlist/remote/search-result/global/[query]'
			params: { query: string }
	  }

export function getPlayerArtistTarget(track: {
	source: Track['source']
	artist: Pick<Artist, 'name' | 'remoteId'> | null
}): ArtistTarget | null {
	const artist = track.artist

	if (!artist) return null

	if (track.source === 'bilibili' && artist.remoteId) {
		return {
			pathname: '/playlist/remote/uploader/[mid]',
			params: { mid: artist.remoteId },
		}
	}

	const channelId =
		track.source === 'youtube' ? extractYouTubeChannelId(artist.remoteId) : null

	if (channelId) {
		return {
			pathname: '/youtube-music',
			params: { kind: 'artist', browseId: channelId, title: artist.name },
		}
	}

	return artist.name.trim()
		? {
				pathname: '/playlist/remote/search-result/global/[query]',
				params: { query: artist.name },
			}
		: null
}

export function playerTrackToYouTubeSong(track: YouTubeTrack): YouTubeSongItem {
	return {
		kind: 'song',
		videoId: track.youtubeMetadata.videoId,
		title: track.title,
		artistName: track.artist?.name ?? '',
		artistUrl: track.artist?.remoteId ?? '',
		artistChannelId:
			extractYouTubeChannelId(track.artist?.remoteId) ?? undefined,
		coverUrl: track.coverUrl,
		duration: track.duration,
	}
}

export function getPlayerCommentsTarget(
	track: Track | null | undefined,
	youtubeEnabled: boolean,
) {
	if (track?.source === 'bilibili')
		return {
			pathname: '/comments/[bvid]' as const,
			params: { bvid: track.bilibiliMetadata.bvid },
		}

	if (track?.source === 'youtube' && youtubeEnabled)
		return {
			pathname: '/comments/youtube/[videoId]' as const,
			params: { videoId: track.youtubeMetadata.videoId },
		}

	return null
}
