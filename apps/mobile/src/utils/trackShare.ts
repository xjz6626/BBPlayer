import type { Track } from '@/types/core/media'

export function getTrackShareUrl(
	track: Track | null | undefined,
	pageNumber?: number,
): string {
	if (track?.source === 'youtube')
		return `https://music.youtube.com/watch?v=${encodeURIComponent(track.youtubeMetadata.videoId)}`

	const base = `https://bbplayer.roitium.com/share/track?id=${encodeURIComponent(track?.uniqueKey ?? '')}&title=${encodeURIComponent(track?.title ?? '')}&cover=${encodeURIComponent(track?.coverUrl ?? '')}`

	return track?.source === 'bilibili' && pageNumber !== undefined
		? `${base}&p=${pageNumber}`
		: base
}
