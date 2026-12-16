import type { VVScene, VVSourceFilter } from '@bbplayer/vv-core'
import type { DesktopSettings } from '@shared/ipc'
import { useInfiniteQuery } from '@tanstack/react-query'
import { Search, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import {
	FeedStatus,
	IconButton,
	Spinner,
	TrackFilters,
} from '@/components/Controls'
import { TrackList, type SimilarRadioAction } from '@/components/TrackRow'
import { distinctTracks } from '@/utils/format'

interface SearchCursor {
	page: number | null
	youtubeContinuation: string | null
	source: VVSourceFilter
}

interface SearchPageProps {
	settings: DesktopSettings
	similar: SimilarRadioAction
	searchShortcutLabel?: string
}

export function SearchPage({
	settings,
	similar,
	searchShortcutLabel = 'Ctrl/Cmd + K',
}: SearchPageProps) {
	const [input, setInput] = useState('')
	const [keyword, setKeyword] = useState('')
	const [scene, setScene] = useState<VVScene>(settings.defaultScene)
	const [source, setSource] = useState<VVSourceFilter>(settings.defaultSource)

	useEffect(() => setScene(settings.defaultScene), [settings.defaultScene])
	useEffect(() => setSource(settings.defaultSource), [settings.defaultSource])

	const initialPageParam: SearchCursor = {
		page: 1,
		youtubeContinuation: null,
		source,
	}

	const search = useInfiniteQuery({
		queryKey: ['catalog', 'search', keyword, scene, source],
		queryFn: ({ pageParam }) =>
			window.vvplayer.search.query({
				keyword,
				scene,
				source: pageParam.source,
				page: pageParam.page ?? undefined,
				youtubeContinuation: pageParam.youtubeContinuation,
			}),
		initialPageParam,
		getNextPageParam: (
			result,
			_pages,
			_previous,
			cursors,
		): SearchCursor | undefined => {
			const page =
				result.nextBilibiliPage && result.nextBilibiliPage <= 100
					? result.nextBilibiliPage
					: null

			const continuation = result.youtubeContinuation

			const youtubeContinuation = cursors.some(
				(cursor) => cursor.youtubeContinuation === continuation,
			)
				? null
				: continuation

			if (!page && !youtubeContinuation) return undefined

			return {
				page,
				youtubeContinuation,
				source:
					page && youtubeContinuation ? 'all' : page ? 'bilibili' : 'youtube',
			}
		},
		enabled: Boolean(keyword),
	})

	const tracks = distinctTracks(
		search.data?.pages.flatMap((result) => result.tracks) ?? [],
	)

	return (
		<div className='page-content'>
			<header className='page-header'>
				<div className='page-title'>
					<span className='page-eyebrow'>Bilibili × YouTube Music</span>
					<h1>全局搜索</h1>
				</div>
			</header>
			<form
				className='search-form glass'
				role='search'
				onSubmit={(event) => {
					event.preventDefault()
					const value = input.trim()

					if (value && keyword === value) void search.refetch()
					else setKeyword(value)
				}}
			>
				<Search aria-hidden='true' />
				<input
					type='text'
					id='desktop-search-input'
					aria-label='搜索歌曲或歌手'
					placeholder={'搜索歌曲或歌手 (' + searchShortcutLabel + ')'}
					value={input}
					maxLength={500}
					onChange={(event) => setInput(event.currentTarget.value)}
				/>
				{(input || keyword) && (
					<IconButton
						label='清空搜索'
						onClick={() => {
							setInput('')
							setKeyword('')
						}}
					>
						<X />
					</IconButton>
				)}
				<button
					type='submit'
					className='button primary'
					disabled={!input.trim()}
				>
					搜索
				</button>
			</form>
			<TrackFilters
				scene={scene}
				source={source}
				onSceneChange={setScene}
				onSourceChange={setSource}
			/>
			{keyword && (
				<section
					className='content-section glass track-panel'
					aria-labelledby='search-results'
				>
					<div className='section-heading'>
						<h2 id='search-results'>
							搜索结果 <span className='count'>{tracks.length}</span>
						</h2>
					</div>
					{tracks.length > 0 && (
						<TrackList
							tracks={tracks}
							similar={similar}
						/>
					)}
					<FeedStatus
						busy={search.isPending}
						error={search.error}
						onRetry={() => {
							if (search.isFetchNextPageError) void search.fetchNextPage()
							else void search.refetch()
						}}
						empty={!tracks.length && !search.hasNextPage}
						emptyMessage='没有找到符合条件的歌曲'
					/>
					{search.hasNextPage && !search.isFetchNextPageError && (
						<div className='load-more'>
							<button
								type='button'
								className='button'
								disabled={search.isFetching}
								onClick={() => void search.fetchNextPage()}
							>
								{search.isFetchingNextPage && <Spinner />} 加载更多
							</button>
						</div>
					)}
				</section>
			)}
		</div>
	)
}
