import type { UnifiedTrack } from '@bbplayer/vv-core'
import type { CommentCursor, CommentPage, UnifiedComment } from '@shared/ipc'
import {
	useInfiniteQuery,
	useMutation,
	useQueryClient,
	type InfiniteData,
} from '@tanstack/react-query'
import { MessageCircle, ThumbsUp, UserRound } from 'lucide-react'
import { useRef, useState } from 'react'

import { FeedStatus, Spinner } from '@/components/Controls'
import { CoverImage } from '@/components/CoverImage'

type CommentSort = 'hot' | 'time'

type CommentQueryKey = readonly (string | UnifiedTrack)[]

function nextCommentCursor(
	page: CommentPage,
	_pages: CommentPage[],
	_cursor: CommentCursor,
	cursors: CommentCursor[],
) {
	return page.hasMore && !cursors.includes(page.nextCursor)
		? page.nextCursor
		: null
}

function CommentTime({ comment }: { comment: UnifiedComment }) {
	if (comment.source === 'youtube')
		return <small>{comment.publishedTime}</small>

	return (
		<small>
			<time dateTime={comment.publishedTime}>
				{new Date(comment.publishedTime).toLocaleString()}
			</time>
		</small>
	)
}

function updatedLikeCount(text: string, liked: boolean) {
	const count = Number(text)

	return Number.isFinite(count)
		? String(Math.max(0, count + (liked ? 1 : -1)))
		: text
}

interface CommentItemProps {
	comment: UnifiedComment
	track: UnifiedTrack
	queryKey: CommentQueryKey
	replies?: boolean
}

function CommentItem({ comment, track, queryKey, replies }: CommentItemProps) {
	const queryClient = useQueryClient()
	const [expanded, setExpanded] = useState(false)

	const like = useMutation({
		mutationFn: (liked: boolean) =>
			window.vvplayer.comments.toggleLike({
				track,
				commentId: comment.id,
				liked,
			}),
		onSuccess: (_result, liked) => {
			queryClient.setQueriesData<InfiniteData<CommentPage, CommentCursor>>(
				replies
					? { queryKey: queryKey.slice(0, -1) }
					: { queryKey, exact: true },
				(current) =>
					current && {
						...current,
						pages: current.pages.map((page) => ({
							...page,
							items: page.items.map((item) =>
								item.id === comment.id && Boolean(item.liked) !== liked
									? {
											...item,
											liked,
											likeCount: updatedLikeCount(item.likeCount, liked),
										}
									: item,
							),
						})),
					},
			)
		},
	})

	const isBili = track.source === 'bilibili'

	const hasReplies =
		replies &&
		(isBili ? Number(comment.replyCount) > 0 : Boolean(comment.replyCursor))

	return (
		<li className='comment-item'>
			<CoverImage
				url={comment.avatarUrl}
				className='account-avatar comment-avatar'
				fallback={<UserRound />}
			/>
			<div className='comment-copy'>
				<div className='comment-meta'>
					<strong>{comment.author}</strong>
					{comment.isOwner && (
						<span className='badge'>{isBili ? 'UP' : '作者'}</span>
					)}
					{comment.pinned && <span className='badge'>置顶</span>}
					<CommentTime comment={comment} />
				</div>
				<p className='comment-text'>{comment.content}</p>
				<div className='stage-toolbar comment-actions'>
					{isBili ? (
						<button
							type='button'
							className='pill'
							aria-pressed={comment.liked ?? false}
							aria-label={comment.liked ? '取消点赞' : '点赞'}
							disabled={like.isPending}
							onClick={() => like.mutate(!comment.liked)}
						>
							{like.isPending ? <Spinner /> : <ThumbsUp />}{' '}
							{comment.likeCount || '0'}
						</button>
					) : (
						<span className='comment-stat'>
							<ThumbsUp /> {comment.likeCount || '0'}
						</span>
					)}
					{hasReplies ? (
						<button
							type='button'
							className='pill'
							aria-expanded={expanded}
							onClick={() => setExpanded(!expanded)}
						>
							<MessageCircle />{' '}
							{expanded ? '收起回复' : (comment.replyCount || '') + ' 回复'}
						</button>
					) : (
						replies && (
							<span className='comment-stat'>
								<MessageCircle /> {comment.replyCount || '0'}
							</span>
						)
					)}
				</div>
				{like.error && (
					<p
						className='playback-error'
						role='alert'
					>
						{like.error.message}
					</p>
				)}
				{expanded && (
					<CommentReplies
						track={track}
						comment={comment}
					/>
				)}
			</div>
		</li>
	)
}

function CommentReplies({
	track,
	comment,
}: {
	track: UnifiedTrack
	comment: UnifiedComment
}) {
	const rootId = comment.id
	const initialPageParam: CommentCursor = comment.replyCursor ?? null
	const queryKey = ['comment-replies', track, rootId] as const

	const {
		data,
		isPending,
		error,
		isFetchingNextPage,
		hasNextPage,
		fetchNextPage,
		refetch,
	} = useInfiniteQuery({
		queryKey,
		queryFn: ({ pageParam }) =>
			window.vvplayer.comments.getReplies({ track, rootId, cursor: pageParam }),
		initialPageParam,
		getNextPageParam: nextCommentCursor,
	})

	const items = data?.pages.flatMap((page) => page.items) ?? []

	return (
		<div className='comment-replies'>
			<ul className='comment-list'>
				{[...new Map(items.map((item) => [item.id, item])).values()].map(
					(item) => (
						<CommentItem
							key={item.id}
							comment={item}
							track={track}
							queryKey={queryKey}
						/>
					),
				)}
			</ul>
			<FeedStatus
				busy={isPending}
				error={error}
				onRetry={() => void (items.length ? fetchNextPage() : refetch())}
				empty={!items.length}
				emptyMessage='暂无回复'
			/>
			{hasNextPage && !error && (
				<CommentLoadMore
					busy={isFetchingNextPage}
					load={() => void fetchNextPage()}
				/>
			)}
		</div>
	)
}

function CommentLoadMore({ busy, load }: { busy: boolean; load: () => void }) {
	return (
		<div className='load-more'>
			<button
				type='button'
				className='button'
				disabled={busy}
				onClick={load}
			>
				{busy && <Spinner />} 加载更多
			</button>
		</div>
	)
}

export function CommentsPanel({ track }: { track: UnifiedTrack }) {
	const [sort, setSort] = useState<CommentSort>('hot')
	const scroll = useRef<HTMLDivElement>(null)
	const queryKey = ['comments', track, sort] as const
	const initialPageParam: CommentCursor = null

	const {
		data,
		isPending,
		error,
		isFetchingNextPage,
		hasNextPage,
		fetchNextPage,
		refetch,
	} = useInfiniteQuery({
		queryKey,
		queryFn: ({ pageParam }) =>
			window.vvplayer.comments.getMain({ track, sort, cursor: pageParam }),
		initialPageParam,
		getNextPageParam: nextCommentCursor,
	})

	const items = data?.pages.flatMap((page) => page.items) ?? []

	return (
		<div className='comments-panel'>
			{track.source === 'bilibili' && (
				<div
					className='choice-group'
					role='group'
					aria-label='评论排序'
				>
					<button
						type='button'
						className='pill'
						aria-pressed={sort === 'hot'}
						onClick={() => {
							setSort('hot')
							scroll.current?.scrollTo(0, 0)
						}}
					>
						按热度
					</button>
					<button
						type='button'
						className='pill'
						aria-pressed={sort === 'time'}
						onClick={() => {
							setSort('time')
							scroll.current?.scrollTo(0, 0)
						}}
					>
						按时间
					</button>
					{data?.pages[0]?.total != null && (
						<span className='badge'>{data.pages[0].total} 条</span>
					)}
				</div>
			)}
			<div
				className='comment-scroll'
				ref={scroll}
			>
				<ul className='comment-list'>
					{[...new Map(items.map((item) => [item.id, item])).values()].map(
						(item) => (
							<CommentItem
								key={item.id}
								comment={item}
								track={track}
								queryKey={queryKey}
								replies
							/>
						),
					)}
				</ul>
				<FeedStatus
					busy={isPending}
					error={error}
					onRetry={() => void (items.length ? fetchNextPage() : refetch())}
					empty={!items.length}
					emptyMessage='暂无评论'
				/>
				{hasNextPage && !error && (
					<CommentLoadMore
						busy={isFetchingNextPage}
						load={() => void fetchNextPage()}
					/>
				)}
			</div>
		</div>
	)
}
