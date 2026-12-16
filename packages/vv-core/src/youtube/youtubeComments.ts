import { resolveYouTubeImageUrl } from './imageUrl.ts'
import { at, object, objects, string, text } from './json.ts'
import {
	isYouTubeResponse,
	type YouTubeResponse,
	type YouTubeValue,
} from './schema.ts'

export interface YouTubeCommentItem {
	id: string
	author: string
	avatar: string | null
	content: string
	publishedTime: string
	likeCount: string
	replyCount: string
	isOwner: boolean
	repliesContinuation: string | null
}

export interface YouTubeCommentsPage {
	items: YouTubeCommentItem[]
	nextContinuation: string | null
}

function continuationToken(node: YouTubeResponse): string | null {
	const token =
		string(at(node, 'continuationCommand', 'token')) ||
		string(at(node, 'nextContinuationData', 'continuation')) ||
		string(at(node, 'reloadContinuationData', 'continuation'))

	return token.trim() ? token : null
}

function continuation(value: YouTubeValue): string | null {
	for (const node of objects(value)) {
		const token = continuationToken(node)

		if (token) return token
	}

	return null
}

/** Visit page renderers in wire order and keep inline replies scoped to their thread. */
function* pageNodes(value: YouTubeValue): Generator<YouTubeResponse> {
	if (Array.isArray(value)) {
		for (const child of value) yield* pageNodes(child)

		return
	}

	if (!isYouTubeResponse(value)) return
	yield value

	if (
		value.commentThreadRenderer ||
		value.commentViewModel ||
		value.commentRenderer
	)
		return

	for (const [key, child] of Object.entries(value)) {
		if (key !== 'replies' && key !== 'frameworkUpdates') yield* pageNodes(child)
	}
}

export function extractYouTubeCommentsContinuation(
	response: YouTubeResponse,
): string | null {
	for (const node of objects(response)) {
		if (
			node.targetId !== 'comments-section' &&
			node.sectionIdentifier !== 'comment-item-section'
		)
			continue

		for (const child of pageNodes(node)) {
			const token = continuationToken(child)

			if (token) return token
		}
	}

	return null
}

function countText(value: YouTubeValue): string {
	return Number.isFinite(value) ? Number(value).toString() : text(value)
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

	const items: YouTubeCommentItem[] = []
	const seen = new Set<string>()
	let nextContinuation: string | null = null

	for (const node of pageNodes(response)) {
		if (node.continuationItemRenderer) {
			nextContinuation ??= continuation(node.continuationItemRenderer)
			continue
		}

		if (
			!node.commentThreadRenderer &&
			!node.commentViewModel &&
			!node.commentRenderer
		)
			continue
		const thread = object(node.commentThreadRenderer)

		const view = object(
			thread.commentViewModel ??
				thread.comment ??
				node.commentViewModel ??
				node,
		)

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
			for (const image of objects(legacy.authorThumbnail)) {
				avatar = string(image.url) || avatar
			}
		}

		items.push({
			id,
			author: text(author.displayName) || text(legacy.authorText),
			avatar: resolveYouTubeImageUrl(avatar, 96) || null,
			content,
			publishedTime:
				text(properties.publishedTime) || text(legacy.publishedTimeText),
			likeCount:
				countText(toolbar.likeCountNotliked) ||
				countText(toolbar.likeCountA11y) ||
				countText(legacy.voteCount),
			replyCount:
				countText(toolbar.replyCount) ||
				countText(thread.replyCount) ||
				countText(legacy.replyCount),
			isOwner:
				author.isCreator === true || legacy.authorIsChannelOwner === true,
			repliesContinuation: continuation(thread.replies),
		})
	}

	return { items, nextContinuation }
}
