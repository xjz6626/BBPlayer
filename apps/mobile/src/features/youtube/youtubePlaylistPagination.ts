import type {
	YouTubeBrowsePage,
	YouTubeCollectionItem,
	YouTubeSongItem,
} from '@/features/youtube/types'

export interface YouTubeCollectionOptions {
	limit?: number
	signal?: AbortSignal
}

export type YouTubeCollectionPageFetcher = (
	browseId: string,
	cursor: string | null,
	params?: string,
) => Promise<YouTubeBrowsePage>

/** Native-free pagination: preserve order, deduplicate songs and stop cyclic cursors. */
export async function collectYouTubeCollectionSongs(
	collection: YouTubeCollectionItem,
	fetchPage: YouTubeCollectionPageFetcher,
	options: YouTubeCollectionOptions = {},
): Promise<YouTubeSongItem[]> {
	const limit = Number.isFinite(options.limit)
		? Math.max(1, Math.min(500, Math.floor(options.limit ?? 500)))
		: 500

	const songs: YouTubeSongItem[] = []
	const videoIds = new Set<string>()
	const tokens = new Set<string>()
	let cursor: string | null = null

	// Bound even empty pages with perpetually new continuation tokens.
	for (let pageIndex = 0; pageIndex < 100; pageIndex++) {
		options.signal?.throwIfAborted()
		const page = await fetchPage(collection.browseId, cursor, collection.params)

		options.signal?.throwIfAborted()

		for (const item of page.items) {
			if (item.kind !== 'song' || !item.videoId || videoIds.has(item.videoId))
				continue
			videoIds.add(item.videoId)
			songs.push(item)

			if (songs.length === limit) return songs
		}

		cursor = page.continuation

		if (!cursor || tokens.has(cursor)) return songs
		tokens.add(cursor)
	}

	throw new Error('YouTube Music 分页过多，请稍后重试')
}
