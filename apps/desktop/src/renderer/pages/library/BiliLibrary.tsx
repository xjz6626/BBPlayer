import type { BiliCollection, BiliTrackPage } from '@shared/ipc'
import {
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from '@tanstack/react-query'
import { ChevronLeft, Trash2 } from 'lucide-react'
import { useState } from 'react'

import { FeedStatus, IconButton } from '@/components/Controls'
import {
	CollectionActions,
	CollectionEntry,
	LibraryLoadMore,
	LibraryTabs,
} from '@/components/LibraryControls'
import {
	TrackList,
	TrackRow,
	type SimilarRadioAction,
} from '@/components/TrackRow'
import { allCollectionPages } from '@/hooks/useLibraryData'
import { distinctTracks } from '@/utils/format'

const SECTIONS = [
	{ id: 'favorites', label: '我的收藏夹' },
	{ id: 'collections', label: '订阅合集' },
	{ id: 'watch-later', label: '稍后再看' },
] as const

type BiliSelection =
	| { kind: 'favorite'; id: number; title: string }
	| { kind: 'collection'; entry: BiliCollection }

function biliTracks(pages: BiliTrackPage[]) {
	return distinctTracks(pages.flatMap(({ items }) => items))
}

interface BiliDetailProps {
	selection: BiliSelection
	back: () => void
	similar: SimilarRadioAction
}

function BiliDetail({ selection, similar, back }: BiliDetailProps) {
	const query = useInfiniteQuery({
		queryKey: ['library', 'bilibili', 'detail', selection],
		queryFn: ({ pageParam }) =>
			selection.kind === 'favorite'
				? window.vvplayer.library.getBiliFavoriteTracks({
						mediaId: selection.id,
						page: pageParam,
					})
				: window.vvplayer.library.getBiliCollectionTracks({
						id: selection.entry.id,
						type: selection.entry.type,
						mid: selection.entry.mid,
						page: pageParam,
					}),
		initialPageParam: 1,
		getNextPageParam: (page) => page.nextPage,
	})

	const tracks = biliTracks(query.data?.pages ?? [])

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
				<h2>
					{query.data?.pages[0]?.title ||
						(selection.kind === 'favorite'
							? selection.title
							: selection.entry.title)}
				</h2>
			</div>
			<CollectionActions
				tracks={tracks}
				disabled={!query.data || query.isFetching}
				loadAll={async () => biliTracks(await allCollectionPages(query))}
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
				empty={!tracks.length && !query.hasNextPage}
				emptyMessage='此列表暂无歌曲'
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

function BiliFavorites({
	select,
}: {
	select: (selection: BiliSelection) => void
}) {
	const { data, isPending, error, refetch } = useQuery({
		queryKey: ['library', 'bilibili', 'favorites'],
		queryFn: () => window.vvplayer.library.getBiliFavorites(),
	})

	return (
		<section className='library-panel glass'>
			<FeedStatus
				busy={isPending}
				error={error}
				onRetry={() => void refetch()}
				empty={!data?.length}
				emptyMessage='暂无收藏夹'
			/>
			<ul className='collection-list'>
				{data?.map(({ id, title }) => (
					<li key={id}>
						<CollectionEntry
							title={title}
							onClick={() => select({ kind: 'favorite', id, title })}
						/>
					</li>
				))}
			</ul>
		</section>
	)
}

function BiliCollections({
	select,
}: {
	select: (selection: BiliSelection) => void
}) {
	const query = useInfiniteQuery({
		queryKey: ['library', 'bilibili', 'collections'],
		queryFn: ({ pageParam }) =>
			window.vvplayer.library.getBiliCollections(pageParam),
		initialPageParam: 1,
		getNextPageParam: (page) => page.nextPage,
	})

	const items = query.data?.pages.flatMap((page) => page.items) ?? []

	return (
		<section className='library-panel glass'>
			<ul className='collection-list'>
				{[
					...new Map(
						items.map((entry) => [entry.type + ':' + entry.id, entry]),
					).values(),
				].map((entry) => (
					<li key={entry.type + ':' + entry.id}>
						<CollectionEntry
							title={entry.title}
							subtitle={entry.trackCount + ' 首'}
							cover={entry.coverUrl}
							onClick={() => select({ kind: 'collection', entry })}
						/>
					</li>
				))}
			</ul>
			<FeedStatus
				busy={query.isPending}
				error={query.error}
				onRetry={() =>
					void (query.isFetchNextPageError
						? query.fetchNextPage()
						: query.refetch())
				}
				empty={!items.length && !query.hasNextPage}
				emptyMessage='暂无订阅合集'
			/>
			{query.hasNextPage && !query.error && (
				<LibraryLoadMore
					busy={query.isFetching}
					onLoad={() => void query.fetchNextPage()}
				/>
			)}
		</section>
	)
}

function WatchLater({ similar }: { similar: SimilarRadioAction }) {
	const queryClient = useQueryClient()
	const queryKey = ['library', 'bilibili', 'watch-later'] as const

	const { data, isPending, error, refetch } = useQuery({
		queryKey,
		queryFn: () => window.vvplayer.library.getBiliWatchLater(),
	})

	const remove = useMutation({
		mutationFn: (aid: number) =>
			window.vvplayer.library.removeBiliWatchLater(aid),
		onSuccess: async () => queryClient.invalidateQueries({ queryKey }),
	})

	return (
		<section className='library-panel glass'>
			<CollectionActions tracks={data?.map(({ track }) => track) ?? []} />
			{remove.error && (
				<p
					className='playback-error'
					role='alert'
				>
					{remove.error.message}
				</p>
			)}
			<FeedStatus
				busy={isPending}
				error={error}
				onRetry={() => void refetch()}
				empty={!data?.length}
				emptyMessage='稍后再看列表为空'
			/>
			<ul className='track-list'>
				{data?.map(({ aid, track }) => (
					<TrackRow
						key={aid}
						track={track}
						similar={similar}
					>
						<IconButton
							label='从稍后再看移除'
							disabled={remove.isPending}
							onClick={() => remove.mutate(aid)}
						>
							<Trash2 />
						</IconButton>
					</TrackRow>
				))}
			</ul>
		</section>
	)
}

export function BiliLibrary({ similar }: { similar: SimilarRadioAction }) {
	const [section, setSection] =
		useState<(typeof SECTIONS)[number]['id']>('favorites')

	const [selection, setSelection] = useState<BiliSelection | null>(null)

	return (
		<>
			<LibraryTabs
				label='B 站媒体库分区'
				items={SECTIONS}
				value={section}
				secondary
				onChange={(id) => {
					setSelection(null)
					setSection(id)
				}}
			/>
			{selection && (
				<BiliDetail
					selection={selection}
					back={() => setSelection(null)}
					similar={similar}
				/>
			)}
			{!selection && section === 'favorites' && (
				<BiliFavorites select={setSelection} />
			)}
			{!selection && section === 'collections' && (
				<BiliCollections select={setSelection} />
			)}
			{section === 'watch-later' && <WatchLater similar={similar} />}
		</>
	)
}
