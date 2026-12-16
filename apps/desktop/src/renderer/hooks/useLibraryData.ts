import {
	queryOptions,
	type InfiniteData,
	type InfiniteQueryObserverResult,
} from '@tanstack/react-query'

export const localPlaylistsQuery = queryOptions({
	queryKey: ['local-playlists'],
	queryFn: () => window.vvplayer.library.listLocalPlaylists(),
})

export const ytEditablePlaylistsQuery = queryOptions({
	queryKey: ['library', 'youtube', 'editable'],
	queryFn: () => window.vvplayer.library.getYtmEditablePlaylists(),
})

interface PaginatedCollection<Page> {
	data?: InfiniteData<Page>
	hasNextPage: boolean
	fetchNextPage: (options: {
		cancelRefetch: boolean
		throwOnError: boolean
	}) => Promise<InfiniteQueryObserverResult<InfiniteData<Page>>>
}

export async function allCollectionPages<Page>({
	data,
	hasNextPage,
	fetchNextPage,
}: PaginatedCollection<Page>) {
	let pages = data?.pages ?? []
	let more = hasNextPage

	while (more) {
		const result = await fetchNextPage({
			cancelRefetch: false,
			throwOnError: true,
		})

		const next = result.data?.pages ?? []

		if (next.length <= pages.length) throw new Error('加载歌单分页失败')
		pages = next
		more = result.hasNextPage
	}

	return pages
}
