import assert from 'node:assert/strict'
import test from 'node:test'

import { tsModuleLoader, plain } from '../../../test/loadTsModule.mjs'

const {
	extractYouTubeCommentsContinuation: extract,
	parseYouTubeCommentsPage: parse,
} = tsModuleLoader()('features/youtube/youtubeComments.ts')

const continuation = (token) => ({
	continuationItemRenderer: {
		continuationEndpoint: { continuationCommand: { token } },
	},
})

const view = (key) => ({
	commentViewModel: { commentViewModel: { commentKey: key } },
})

const thread = (key, reply = 'reply-token') => ({
	commentThreadRenderer: {
		...view(key),
		replies: { commentRepliesRenderer: { contents: [continuation(reply)] } },
	},
})

const entity = (key, overrides = {}) => ({
	payload: {
		commentEntityPayload: {
			key,
			author: {
				displayName: `Author ${key}`,
				avatarThumbnailUrl: 'http://yt3.ggpht.com/avatar=s48-c-k',
			},
			properties: {
				commentId: `id-${key}`,
				publishedTime: '2 days ago',
				content: { content: `Text ${key}\n第二行` },
			},
			toolbar: { likeCountNotliked: '123', replyCount: '2', heartActive: true },
			...overrides,
		},
	},
})

const response = (contents, mutations) => ({
	onResponseReceivedEndpoints: [
		{
			reloadContinuationItemsCommand: {
				targetId: 'comments-section',
				continuationItems: contents,
			},
		},
	],
	frameworkUpdates: { entityBatchUpdate: { mutations } },
})

test('initial continuation only comes from comments section and supports sectionIdentifier', () => {
	assert.equal(
		extract({
			recommendations: continuation('wrong'),
			comments: {
				targetId: 'comments-section',
				contents: [continuation('comments')],
			},
		}),
		'comments',
	)
	assert.equal(
		extract({
			sections: [
				{
					sectionIdentifier: 'comment-item-section',
					contents: [continuation('section')],
				},
			],
		}),
		'section',
	)
	assert.equal(
		extract({
			sections: [{ targetId: 'other', contents: [continuation('wrong')] }],
		}),
		null,
	)
	assert.equal(extract({ targetId: 'comments-section', contents: [] }), null)
})

test('threads resolve entity keys in renderer order, metadata and reply tokens without consuming reply continuations', () => {
	const input = response(
		[thread('second'), thread('first'), continuation('next-page')],
		[entity('first'), entity('second')],
	)

	input.onResponseReceivedEndpoints[0].reloadContinuationItemsCommand.continuationItems[0].commentThreadRenderer.commentViewModel.commentViewModel.pinnedText =
		{ content: 'Pinned' }
	const page = plain(parse(input))
	assert.deepEqual(
		page.items.map((item) => item.id),
		['id-second', 'id-first'],
	)
	assert.deepEqual(page.items[0], {
		id: 'id-second',
		authorName: 'Author second',
		authorAvatarUrl: 'https://yt3.ggpht.com/avatar=s96-c-k',
		publishedTimeText: '2 days ago',
		content: 'Text second\n第二行',
		likeCountText: '123',
		replyCountText: '2',
		replyContinuation: 'reply-token',
		isPinned: true,
		isHearted: true,
	})
	assert.equal(page.nextContinuation, 'next-page')
	assert.equal(
		parse(response([thread('first')], [entity('first')])).nextContinuation,
		null,
	)
})

test('standalone reply view models preserve wire order rather than framework mutation order', () => {
	const page = plain(
		parse(
			response(
				[view('r2'), view('r1'), continuation('more-replies')],
				[entity('r1'), entity('unreferenced'), entity('r2')],
			),
		),
	)

	assert.deepEqual(
		page.items.map((item) => item.id),
		['id-r2', 'id-r1'],
	)
	assert.equal(
		page.items.every((item) => item.replyContinuation === null),
		true,
	)
	assert.equal(page.nextContinuation, 'more-replies')
})

test('malformed/missing entities are skipped, repeated comments dedupe, missing optional fields get defaults', () => {
	const page = plain(
		parse(
			response(
				[
					thread('missing'),
					view('empty'),
					view('bare'),
					view('bare'),
					view('not-strings'),
				],
				[
					entity('empty', { properties: { content: { content: ' ' } } }),
					{
						payload: {
							commentEntityPayload: {
								key: 'bare',
								properties: { content: { content: 'reply' } },
								toolbar: { likeCountA11y: '1 like' },
							},
						},
					},
					entity('not-strings', { properties: { content: { content: 123 } } }),
				],
			),
		),
	)

	assert.deepEqual(page.items, [
		{
			id: 'bare',
			authorName: '',
			authorAvatarUrl: null,
			publishedTimeText: '',
			content: 'reply',
			likeCountText: '1 like',
			replyCountText: '',
			replyContinuation: null,
			isPinned: false,
			isHearted: false,
		},
	])
	assert.deepEqual(plain(parse({})), { items: [], nextContinuation: null })
})

test('legacy public comment renderers remain readable, including runs and badges', () => {
	const page = plain(
		parse({
			contents: [
				{
					commentThreadRenderer: {
						comment: {
							commentRenderer: {
								commentId: 'old',
								authorText: { simpleText: 'Legacy' },
								contentText: { runs: [{ text: 'one ' }, { text: 'two' }] },
								publishedTimeText: { runs: [{ text: '1 year ago' }] },
								voteCount: { simpleText: '5' },
								pinnedCommentBadge: {},
								creatorHeart: {},
							},
						},
					},
				},
			],
		}),
	)

	assert.equal(page.items[0].content, 'one two')
	assert.equal(page.items[0].isPinned, true)
	assert.equal(page.items[0].isHearted, true)
})

function apiWith(respond) {
	const calls = []

	const api = tsModuleLoader({
		'@bbplayer/orpheus': {
			Orpheus: {
				requestYouTubeMusicJson: async (endpoint, json, subscriptions) => {
					const body = JSON.parse(json)
					calls.push({ endpoint, body, subscriptions })

					return JSON.stringify(await respond(endpoint, body))
				},
			},
		},
		'react-native': { Platform: { OS: 'android' } },
	})('features/youtube/api.ts')

	return { api, calls }
}

test('API bootstraps public WEB comments then posts body-only continuation; pagination and replies reuse web/next', async () => {
	const { api, calls } = apiWith((_endpoint, body) =>
		body.videoId
			? { targetId: 'comments-section', contents: [continuation('start')] }
			: response([view('one'), continuation('more')], [entity('one')]),
	)

	assert.equal(
		(await api.getYouTubeComments('MTXs3LIAE24')).items[0].id,
		'id-one',
	)
	await api.getYouTubeComments('MTXs3LIAE24', 'next')
	await api.getYouTubeCommentReplies('reply')
	assert.deepEqual(calls, [
		{
			endpoint: 'web/next',
			body: { videoId: 'MTXs3LIAE24' },
			subscriptions: false,
		},
		...['start', 'next', 'reply'].map((token) => ({
			endpoint: 'web/next',
			body: { continuation: token },
			subscriptions: false,
		})),
	])
})

test('disabled comments return an empty page without blind continuation requests; network errors propagate', async () => {
	const empty = apiWith(() => ({}))
	assert.deepEqual(plain(await empty.api.getYouTubeComments('MTXs3LIAE24')), {
		items: [],
		nextContinuation: null,
	})
	assert.equal(empty.calls.length, 1)

	const failed = apiWith(() => {
		throw new Error('offline')
	})

	await assert.rejects(failed.api.getYouTubeCommentReplies('reply'), /offline/)
})
