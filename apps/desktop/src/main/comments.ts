import type { UnifiedTrack, YouTubeCommentItem } from '@bbplayer/vv-core'

import type {
	CommentCursor,
	CommentPage,
	IpcArgs,
	UnifiedComment,
} from '../shared/ipc'

import type { BilibiliClient } from './bilibili'
import type { YouTubeClient } from './youtube'

function bilibiliVideo(track: UnifiedTrack) {
	const bvid = track.bilibiliTrack?.bilibiliMetadata.bvid

	if (track.source !== 'bilibili' || !bvid)
		throw new TypeError('Missing Bilibili video ID')

	return bvid
}

function youtubeVideo(track: UnifiedTrack) {
	const videoId = track.youtubeSong?.videoId

	if (track.source !== 'youtube' || !videoId)
		throw new TypeError('Missing YouTube video ID')

	return videoId
}

function youtubeCursor(cursor: CommentCursor): string | null {
	if (cursor === null) return null

	// oxlint-disable-next-line anti-slop/no-runtime-typeof -- IPC continuation tokens must remain opaque strings.
	if (typeof cursor !== 'string' || !cursor)
		throw new TypeError('Invalid YouTube comment cursor')

	return cursor
}

function youtubeComment({
	avatar,
	repliesContinuation,
	...comment
}: YouTubeCommentItem): UnifiedComment {
	return {
		...comment,
		source: 'youtube',
		avatarUrl: avatar,
		replyCursor: repliesContinuation ?? undefined,
	}
}

export class CommentsService {
	private readonly replyTokens = new Map<string, string>()

	constructor(
		private readonly bilibili: BilibiliClient,
		private readonly youtube: YouTubeClient,
	) {}

	async getMain({
		track,
		sort = 'hot',
		cursor = null,
	}: IpcArgs<'comments:getMain'>[0]): Promise<CommentPage> {
		if (track.source === 'bilibili')
			return this.bilibili.getComments(
				bilibiliVideo(track),
				sort,
				Number(cursor ?? 0),
				Number(track.artistId),
			)

		const videoId = youtubeVideo(track)

		const page = await this.youtube.getComments(
			videoId,
			youtubeCursor(cursor),
			sort,
		)

		for (const { id, repliesContinuation } of page.items) {
			if (!repliesContinuation) continue
			const oldest = this.replyTokens.keys().next().value

			if (this.replyTokens.size >= 2000 && oldest !== undefined)
				this.replyTokens.delete(oldest)
			this.replyTokens.set(videoId + ':' + id, repliesContinuation)
		}

		return {
			items: page.items.map(youtubeComment),
			nextCursor: page.nextContinuation,
			hasMore: page.nextContinuation !== null,
		}
	}

	async getReplies({
		track,
		rootId,
		cursor = null,
	}: IpcArgs<'comments:getReplies'>[0]): Promise<CommentPage> {
		if (track.source === 'bilibili')
			return this.bilibili.getCommentReplies(
				bilibiliVideo(track),
				rootId,
				Number(cursor ?? 1),
				Number(track.artistId),
			)

		const videoId = youtubeVideo(track)

		const token =
			youtubeCursor(cursor) ?? this.replyTokens.get(videoId + ':' + rootId)

		if (!token) return { items: [], nextCursor: null, hasMore: false }

		const page = await this.youtube.getComments(videoId, token)

		return {
			items: page.items.map(youtubeComment),
			nextCursor: page.nextContinuation,
			hasMore: page.nextContinuation !== null,
		}
	}

	toggleLike({ track, commentId, liked }: IpcArgs<'comments:toggleLike'>[0]) {
		return this.bilibili.setCommentLike(bilibiliVideo(track), commentId, liked)
	}
}
