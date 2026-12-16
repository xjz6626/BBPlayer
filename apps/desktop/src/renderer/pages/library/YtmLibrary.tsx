import {
	isEditableYouTubePlaylist,
	toUnifiedYouTubeTrack,
	type YouTubeCollectionItem,
} from '@bbplayer/vv-core'
import type { YtmCollectionPage, YtmLibrarySection } from '@shared/ipc'
import {
	useInfiniteQuery,
	useQuery,
	type InfiniteData,
} from '@tanstack/react-query'
import { ChevronLeft, Pencil, Plus } from 'lucide-react'
import { useState } from 'react'

import { FeedStatus } from '@/components/Controls'
import {
	CollectionActions,
	CollectionEntry,
	LibraryLoadMore,
	LibraryTabs,
} from '@/components/LibraryControls'
import { TrackList, type SimilarRadioAction } from '@/components/TrackRow'
import {
	allCollectionPages,
	ytEditablePlaylistsQuery,
} from '@/hooks/useLibraryData'
import { YtmPlaylistEditor } from '@/pages/library/YtmPlaylistEditor'
import { distinctTracks } from '@/utils/format'

const SECTIONS = [
	{ id: 'likes', label: '喜欢的音乐' },
	{ id: 'playlists', label: '我的歌单' },
	{ id: 'albums', label: '收藏专辑' },
	{ id: 'artists', label: '关注歌手' },
] satisfies { id: YtmLibrarySection; label: string }[]

function ytmTracks(pages: YtmCollectionPage[]) {
	return distinctTracks(
		pages.flatMap(({ items }) =>
			items.flatMap((item) =>
				item.kind === 'song' ? [toUnifiedYouTubeTrack(item)] : [],
			),
		),
	)
}

function nextYtmPage(
	page: YtmCollectionPage,
	_pages: YtmCollectionPage[],
	_cursor: string | null,
	cursors: (string | null)[],
) {
	return cursors.includes(page.continuation) ? null : page.continuation
}

interface YtmEntriesProps {
	pages: YtmCollectionPage[]
	onSelect: (item: YouTubeCollectionItem) => void
}

function YtmEntries({ pages, onSelect }: YtmEntriesProps) {
	const items = pages.flatMap(({ items: entries }) =>
		entries.flatMap((item) => (item.kind === 'song' ? [] : [item])),
	)

	return (
		<ul className='collection-list'>
			{[...new Map(items.map((item) => [item.browseId, item])).values()].map(
				(item) => (
					<li key={item.browseId}>
						<CollectionEntry
							title={item.title}
							subtitle={item.subtitle}
							cover={item.coverUrl}
							onClick={() => onSelect(item)}
						/>
					</li>
				),
			)}
		</ul>
	)
}

interface YtmDetailProps {
	collection: YouTubeCollectionItem
	back: () => void
	onSelect: (item: YouTubeCollectionItem) => void
	similar: SimilarRadioAction
}

function YtmDetail({ collection, back, onSelect, similar }: YtmDetailProps) {
	const { browseId, params } = collection
	const [editing, setEditing] = useState(false)

	const editable = useQuery({
		...ytEditablePlaylistsQuery,
		enabled: collection.kind === 'playlist',
	})

	const canEdit =
		isEditableYouTubePlaylist(collection) ||
		editable.data?.some((item) => item.browseId === browseId)

	const initialPageParam: string | null = null

	const query = useInfiniteQuery({
		queryKey: ['library', 'youtube', 'detail', browseId, params],
		queryFn: ({ pageParam }) =>
			window.vvplayer.library.getYtmCollectionDetail({
				browseId,
				params,
				continuation: pageParam,
			}),
		initialPageParam,
		getNextPageParam: nextYtmPage,
	})

	const pages = query.data?.pages ?? []
	const tracks = ytmTracks(pages)
	const title = pages[0]?.header?.title || collection.title

	const titles = new Map(
		tracks.map((track) => [track.youtubeSong?.videoId, track.title]),
	)

	const removable = [
		...new Map(
			pages.flatMap((page) =>
				page.playlistItems.map((item) => [item.setVideoId, item] as const),
			),
		).values(),
	].map((item) => ({
		...item,
		title: titles.get(item.videoId) ?? item.videoId,
	}))

	return (
		<section className='library-panel glass'>
			<div className='stage-toolbar'>
				<button
					type='button'
					className='button'
					onClick={back}
				>
					<ChevronLeft /> 返回
				</button>
				<h2>{title}</h2>
			</div>
			<CollectionActions
				tracks={tracks}
				disabled={!query.data || query.isFetching}
				loadAll={async () => ytmTracks(await allCollectionPages(query))}
			>
				{canEdit && (
					<button
						type='button'
						className='button'
						onClick={() => setEditing(true)}
					>
						<Pencil /> 编辑 YT 歌单
					</button>
				)}
			</CollectionActions>
			<YtmEntries
				pages={pages}
				onSelect={onSelect}
			/>
			<TrackList
				tracks={tracks}
				similar={similar}
			/>
			<FeedStatus
				busy={query.isPending}
				error={query.error}
				onRetry={() =>
					void (query.isFetchNextPageError
						? query.fetchNextPage()
						: query.refetch())
				}
				empty={!query.hasNextPage && !pages.some((page) => page.items.length)}
				emptyMessage='此列表暂无内容'
			/>
			{query.hasNextPage && !query.error && (
				<LibraryLoadMore
					busy={query.isFetching}
					onLoad={() => void query.fetchNextPage({ cancelRefetch: false })}
				/>
			)}
			{editing && (
				<YtmPlaylistEditor
					playlist={{ ...collection, title }}
					removable={removable}
					loadingMore={query.isFetching}
					loadMore={
						query.hasNextPage
							? () => void query.fetchNextPage({ cancelRefetch: false })
							: undefined
					}
					loadError={query.error}
					onClose={() => setEditing(false)}
					onSaved={(updated) => {
						onSelect(updated)
						setEditing(false)
					}}
				/>
			)}
		</section>
	)
}

interface YtmSectionProps {
	section: YtmLibrarySection
	similar: SimilarRadioAction
	onSelect: (item: YouTubeCollectionItem) => void
}

interface YtmSectionCursor {
	browseId: string
	continuation: string
}

function YtmSection({ section, similar, onSelect }: YtmSectionProps) {
	const initialPageParam: YtmSectionCursor | null = null

	const query = useInfiniteQuery<
		YtmCollectionPage,
		Error,
		InfiniteData<YtmCollectionPage>,
		string[],
		YtmSectionCursor | null
	>({
		queryKey: ['library', 'youtube', 'section', section],
		queryFn: ({ pageParam }) =>
			pageParam
				? window.vvplayer.library.getYtmCollectionDetail(pageParam)
				: window.vvplayer.library.getYtmLibrarySection(section),
		initialPageParam,
		getNextPageParam: (
			{ browseId, continuation },
			_pages,
			_cursor,
			cursors,
		) => {
			if (
				!continuation ||
				cursors.some((cursor) => cursor?.continuation === continuation)
			)
				return null

			return { browseId, continuation }
		},
	})

	const pages = query.data?.pages ?? []
	const tracks = ytmTracks(pages)

	return (
		<section className='library-panel glass'>
			{section === 'likes' && (
				<CollectionActions
					tracks={tracks}
					disabled={!query.data || query.isFetching}
					loadAll={async () => ytmTracks(await allCollectionPages(query))}
				/>
			)}
			<YtmEntries
				pages={pages}
				onSelect={onSelect}
			/>
			<TrackList
				tracks={tracks}
				similar={similar}
			/>
			<FeedStatus
				busy={query.isPending}
				error={query.error}
				onRetry={() =>
					void (query.isFetchNextPageError
						? query.fetchNextPage()
						: query.refetch())
				}
				empty={!query.hasNextPage && !pages.some((page) => page.items.length)}
				emptyMessage='此分区暂无内容'
			/>
			{query.hasNextPage && !query.error && (
				<LibraryLoadMore
					busy={query.isFetching}
					onLoad={() => void query.fetchNextPage({ cancelRefetch: false })}
				/>
			)}
		</section>
	)
}

export function YtmLibrary({ similar }: { similar: SimilarRadioAction }) {
	const [section, setSection] = useState<YtmLibrarySection>('likes')

	const [collection, setCollection] = useState<YouTubeCollectionItem | null>(
		null,
	)

	const [creating, setCreating] = useState(false)

	return (
		<>
			<div className='stage-toolbar library-subnav'>
				<LibraryTabs
					label='YT Music 媒体库分区'
					items={SECTIONS}
					value={section}
					secondary
					onChange={(id) => {
						setCollection(null)
						setSection(id)
					}}
				/>
				<button
					type='button'
					className='button'
					onClick={() => setCreating(true)}
				>
					<Plus /> 新建 YT 歌单
				</button>
			</div>
			{collection ? (
				<YtmDetail
					key={collection.browseId}
					collection={collection}
					similar={similar}
					back={() => setCollection(null)}
					onSelect={setCollection}
				/>
			) : (
				<YtmSection
					section={section}
					similar={similar}
					onSelect={setCollection}
				/>
			)}
			{creating && (
				<YtmPlaylistEditor
					onClose={() => setCreating(false)}
					onSaved={(created) => {
						setSection('playlists')
						setCollection(created)
						setCreating(false)
					}}
				/>
			)}
		</>
	)
}
