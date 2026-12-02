import {
	toUnifiedBilibiliTrack,
	toUnifiedYouTubeTrack,
	type UnifiedMusicTrack,
} from '@/features/vv/types'
import { syncFacade } from '@/lib/facades/syncBilibiliPlaylist'
import { saveYouTubeSong } from '@/lib/services/youtubeMusic'
import type { Track } from '@/types/core/media'
import { returnOrThrowAsync } from '@/utils/neverthrow-utils'
import { addToQueue } from '@/utils/player'

export async function persistUnifiedTrack(
	item: UnifiedMusicTrack,
): Promise<Track> {
	if (item.source === 'bilibili' && item.bilibiliTrack)
		return returnOrThrowAsync(syncFacade.addTrackToLocal(item.bilibiliTrack))

	if (item.source === 'youtube' && item.youtubeSong)
		return saveYouTubeSong(item.youtubeSong)
	throw new Error('曲目缺少来源元数据')
}

export async function persistUnifiedTracks(
	items: readonly UnifiedMusicTrack[],
): Promise<Track[]> {
	const bili = items.flatMap((item) =>
		item.bilibiliTrack ? [item.bilibiliTrack] : [],
	)

	const savedBili = bili.length
		? await returnOrThrowAsync(syncFacade.addTracksToLocal(bili))
		: []

	const byKey = new Map<string, Track>(
		savedBili.map((track) => [track.uniqueKey, track]),
	)

	// Serialize SQLite writes; a shared connection cannot run concurrent transactions.
	for (const item of items) {
		if (item.source === 'youtube')
			byKey.set(item.uniqueKey, await persistUnifiedTrack(item))
	}

	return items.flatMap((item) => {
		const track = byKey.get(item.uniqueKey)

		return track ? [track] : []
	})
}

export async function playUnifiedTracks(items: readonly UnifiedMusicTrack[]) {
	if (items.length === 0) throw new Error('还没有可播放的歌曲')
	const tracks = await persistUnifiedTracks(items)

	if (
		!tracks.length ||
		!(await addToQueue({
			tracks,
			clearQueue: true,
			playNow: true,
			playNext: false,
		}))
	)
		throw new Error('播放失败，请重试')
}

export function unifyStoredTrack(track: Track): UnifiedMusicTrack {
	if (track.source === 'bilibili') return toUnifiedBilibiliTrack(track)

	if (track.source === 'youtube')
		return toUnifiedYouTubeTrack({
			kind: 'song',
			videoId: track.youtubeMetadata.videoId,
			title: track.title,
			artistName: track.artist?.name ?? '',
			artistUrl: track.artist?.remoteId ?? '',
			coverUrl: track.coverUrl,
			duration: track.duration,
		})
	throw new Error('本地音频暂不支持相似漫游')
}
