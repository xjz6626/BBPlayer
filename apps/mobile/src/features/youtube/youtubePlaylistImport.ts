import { browseYouTubeMusic } from '@/features/youtube/api'
import type { YouTubeCollectionItem } from '@/features/youtube/types'
import {
	collectYouTubeCollectionSongs,
	type YouTubeCollectionOptions,
} from '@/features/youtube/youtubePlaylistPagination'
import { playlistKeys } from '@/hooks/queries/db/playlist'
import { queryClient } from '@/lib/config/queryClient'
import db from '@/lib/db/db'
import { playlistService } from '@/lib/services/playlistService'
import { saveYouTubeSong } from '@/lib/services/youtubeMusic'
import { returnOrThrowAsync } from '@/utils/neverthrow-utils'

export { collectYouTubeCollectionSongs } from '@/features/youtube/youtubePlaylistPagination'

export async function importYouTubeCollectionToLocalPlaylist(
	collection: YouTubeCollectionItem,
	options: YouTubeCollectionOptions = {},
): Promise<{ playlistId: number; count: number }> {
	if (collection.kind === 'artist') throw new Error('请打开歌单或专辑后导入')

	const songs = await collectYouTubeCollectionSongs(
		collection,
		browseYouTubeMusic,
		options,
	)

	if (!songs.length) throw new Error('这个歌单或专辑暂无可导入的歌曲')
	const trackIds: number[] = []

	// SQLite shares one connection; serialize writes rather than nesting transactions.
	for (const song of songs) {
		options.signal?.throwIfAborted()
		trackIds.push((await saveYouTubeSong(song)).id)
	}

	options.signal?.throwIfAborted()

	const result = await db.transaction(async (tx) => {
		const service = playlistService.withDB(tx)

		const playlist = await returnOrThrowAsync(
			service.createPlaylist({
				type: 'local',
				title: collection.title.trim() || 'YouTube Music 歌单',
				coverUrl: collection.coverUrl ?? songs[0].coverUrl,
				description: collection.subtitle || '从 YouTube Music 导入',
			}),
		)

		const added = await returnOrThrowAsync(
			// Local playlists read descending sort keys; insertion grows keys, so reverse
			// the input once to keep the remote album/playlist order in the local list.
			service.addManyTracksToLocalPlaylist(playlist.id, trackIds.toReversed()),
		)

		return { playlistId: playlist.id, count: added.length }
	})

	await Promise.all([
		queryClient.invalidateQueries({ queryKey: playlistKeys.all }),
		queryClient.invalidateQueries({ queryKey: ['recentPlaylists'] }),
	])

	return result
}
