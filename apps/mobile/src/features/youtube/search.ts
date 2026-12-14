import { Orpheus } from '@bbplayer/orpheus'
import { Platform } from 'react-native'

import { searchYouTubeMusicRich, youtubeCloudKey } from '@/features/youtube/api'
import { useYouTubeAccount } from '@/features/youtube/YouTubeAccountDialog'
import {
	nextYouTubeSearchCursor,
	searchYouTubeMusicPage,
	type SearchCursor,
} from '@/features/youtube/youtubeSearchPagination'
import { useTracedInfiniteQuery } from '@/hooks/utils/useTracedQuery'

export function useYouTubeMusicSearch(query: string) {
	const { data: account } = useYouTubeAccount()
	const initialPageParam: SearchCursor = { source: 'rich', cursor: null }

	return useTracedInfiniteQuery({
		span: { name: 'youtube.search.rich' },
		queryKey: [
			...youtubeCloudKey,
			account?.revision ?? 'guest',
			'rich-search',
			query,
		],
		queryFn: async ({ pageParam, signal }) => {
			const page = await searchYouTubeMusicPage(
				query,
				pageParam,
				(text, cursor) => searchYouTubeMusicRich(text, undefined, cursor),
				(text, cursor) => Orpheus.searchYouTubeMusic(text, cursor),
			)

			signal.throwIfAborted()

			return page
		},
		initialPageParam,
		getNextPageParam: (page, _pages, _previous, params) =>
			nextYouTubeSearchCursor(page, params),
		enabled:
			Platform.OS === 'android' && account !== undefined && !!query.trim(),
		staleTime: 2 * 60 * 1000,
		retry: 1,
		meta: { silent: true },
	})
}
