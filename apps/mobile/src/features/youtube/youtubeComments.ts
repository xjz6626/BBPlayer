import { resolveYouTubeImageUrl } from '@/utils/imageUrl'

import { at, object, objects, string, text } from './json'
import {
	isYouTubeResponse,
	type YouTubeResponse,
	type YouTubeValue,
} from './schema'

export interface YouTubeCommentItem {
	id: string
	authorName: string
	authorAvatarUrl: string | null
	publishedTimeText: string
	content: string
	likeCountText: string
	replyCountText: string
	replyContinuation: string | null
	isPinned: boolean
	isHearted: boolean
}

export interface YouTubeCommentsPage {
	items: YouTubeCommentItem[]
	nextContinuation: string | null
}

function continuation(value: YouTubeValue): string | null {
	for (const node of objects(value)) {
		const token =
			string(at(node, 'continuationCommand', 'token')) ||
			string(at(node, 'nextContinuationData', 'continuation')) ||
			string(at(node, 'reloadContinuationData', 'continuation'))

		if (token.trim()) return token
	}

	return null
}

export function extractYouTubeCommentsContinuation(
	response: YouTubeResponse,
): string | null {
	for (const node of objects(response)) {
		if (
			node.targetId === 'comments-section' ||
			node.sectionIdentifier === 'comment-item-section'
		) {
			const token = continuation(node)

			if (token) return token
		}
	}

	return null
}

export function parseYouTubeCommentsPage(
	response: YouTubeResponse,
): YouTubeCommentsPage {
	const entities = new Map<string, YouTubeResponse>()

	for (const node of objects(response)) {
		const entity = object(node.commentEntityPayload)
		const key = string(entity.key)

		if (key) entities.set(key, entity)
	}

	const entries: { view: YouTubeResponse; thread: YouTubeResponse }[] = []
	let nextContinuation: string | null = null

	function visit(value: YouTubeValue) {
		if (Array.isArray(value)) {
			for (const child of value) visit(child)

			return
		}

		if (!isYouTubeResponse(value)) return

		if (isYouTubeResponse(value.commentThreadRenderer)) {
			const thread = value.commentThreadRenderer
			entries.push({
				view: object(thread.commentViewModel ?? thread.comment),
				thread,
			})

			return // Inline replies and their continuations belong to this thread only.
		}

		if (isYouTubeResponse(value.commentViewModel)) {
			entries.push({ view: value.commentViewModel, thread: {} })

			return
		}

		if (isYouTubeResponse(value.commentRenderer)) {
			entries.push({ view: value, thread: {} })

			return
		}

		if (value.continuationItemRenderer) {
			nextContinuation ??= continuation(value.continuationItemRenderer)

			return
		}

		for (const [key, child] of Object.entries(value)) {
			if (key !== 'replies' && key !== 'frameworkUpdates') visit(child)
		}
	}

	visit(response)

	const items: YouTubeCommentItem[] = []
	const seen = new Set<string>()

	for (const { view, thread } of entries) {
		const model = object(view.commentViewModel ?? view)
		const entity = entities.get(string(model.commentKey))
		const legacy = object(view.commentRenderer)
		const properties = object(entity?.properties)
		const author = object(entity?.author)
		const toolbar = object(entity?.toolbar)

		const id =
			string(properties.commentId) ||
			string(model.commentId) ||
			string(legacy.commentId) ||
			string(entity?.key)

		const content = text(properties.content) || text(legacy.contentText)

		if (!id || !content.trim() || seen.has(id)) continue
		seen.add(id)
		let avatar = string(author.avatarThumbnailUrl)

		if (!avatar) {
			for (const node of objects(legacy.authorThumbnail)) {
				if (string(node.url)) avatar = string(node.url)
			}
		}

		items.push({
			id,
			authorName: text(author.displayName) || text(legacy.authorText),
			authorAvatarUrl: resolveYouTubeImageUrl(avatar, 96) || null,
			publishedTimeText:
				text(properties.publishedTime) || text(legacy.publishedTimeText),
			content,
			likeCountText:
				text(toolbar.likeCountNotliked) ||
				text(toolbar.likeCountA11y) ||
				text(legacy.voteCount),
			replyCountText: text(toolbar.replyCount) || text(thread.replyCount),
			replyContinuation: continuation(thread.replies),
			isPinned: !!(
				model.pinnedText ||
				thread.pinnedCommentBadge ||
				legacy.pinnedCommentBadge ||
				properties.isPinned === true
			),
			isHearted:
				toolbar.heartActive === true ||
				toolbar.isHearted === true ||
				!!legacy.creatorHeart ||
				model.isHearted === true,
		})
	}

	return { items, nextContinuation }
}
