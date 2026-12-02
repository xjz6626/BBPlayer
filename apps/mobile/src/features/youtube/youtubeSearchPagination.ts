import type {
	YouTubeBrowsePage,
	YouTubeMusicSong,
	YouTubeSongItem,
} from '@/features/youtube/types'

export interface SearchCursor {
	source: 'rich' | 'fallback'
	cursor: string | null
}

export interface YouTubeSearchPage extends YouTubeBrowsePage {
	searchSource: SearchCursor['source']
}

export async function searchYouTubeMusicPage(
	query: string,
	page: SearchCursor,
	fetchRich: (
		query: string,
		cursor: string | null,
	) => Promise<YouTubeBrowsePage>,
	fetchFallback: (
		query: string,
		cursor: string | null,
	) => Promise<{ items: YouTubeMusicSong[]; continuation: string | null }>,
): Promise<YouTubeSearchPage> {
	let rich: YouTubeBrowsePage | undefined

	if (page.source === 'rich') {
		try {
			rich = await fetchRich(query, page.cursor)

			if (rich.items.some((item) => item.kind === 'song'))
				return { ...rich, searchSource: 'rich' }
		} catch {
			// The native song search remains available when WEB_REMIX search fails.
		}
	}

	// Continuations belong to one endpoint. Never pass a rich token to fallback.
	const fallback = await fetchFallback(
		query,
		page.source === 'fallback' ? page.cursor : null,
	)

	return {
		shelves: rich?.shelves ?? [],
		chips: rich?.chips ?? [],
		items: [
			...(rich?.items ?? []),
			...fallback.items.map((song): YouTubeSongItem => ({
				...song,
				kind: 'song',
			})),
		],
		continuation: fallback.continuation,
		searchSource: 'fallback',
	}
}

export function nextYouTubeSearchCursor(
	page: YouTubeSearchPage,
	previous: readonly SearchCursor[],
): SearchCursor | undefined {
	const cursor = page.continuation

	if (
		!cursor ||
		previous.some(
			(param) => param.source === page.searchSource && param.cursor === cursor,
		)
	)
		return undefined

	return { source: page.searchSource, cursor }
}
