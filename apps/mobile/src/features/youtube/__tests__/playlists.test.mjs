import assert from 'node:assert/strict'
import test from 'node:test'

import { tsModuleLoader, plain } from '../../../test/loadTsModule.mjs'

const song = { kind: 'song', videoId: 'MTXs3LIAE24', title: '新曲' }

const playlist = {
	kind: 'playlist',
	browseId: 'VLPLmine',
	title: '我的歌单',
	owned: true,
}

function apiWith(respond) {
	const calls = []

	const load = tsModuleLoader({
		'@bbplayer/orpheus': {
			Orpheus: {
				requestYouTubeMusicJson: async (endpoint, json) => {
					const body = JSON.parse(json)
					calls.push({ endpoint, body })

					return JSON.stringify(await respond(endpoint, body))
				},
			},
		},
		'react-native': { Platform: { OS: 'android' } },
	})

	return {
		api: load('features/youtube/api.ts'),
		parser: load('features/youtube/parsers.ts'),
		calls,
	}
}

const option = (id, contains = 'NONE', privacy = 'PRIVATE') => ({
	playlistAddToOptionRenderer: {
		playlistId: id,
		title: { simpleText: id },
		containsSelectedVideos: contains,
		privacy,
	},
})

const renderer = (id, owned) => ({
	musicTwoRowItemRenderer: {
		title: { simpleText: id },
		navigationEndpoint: { browseEndpoint: { browseId: `VL${id}` } },
		menu: owned ? { playlistEditorEndpoint: { playlistId: id } } : {},
	},
})

test('picker parses writable options, inclusion/privacy and excludes system lists and duplicates', () => {
	const { parser } = apiWith(() => ({}))

	const result = parser.parseAddToPlaylistOptions({
		contents: [
			option('PLmine', 'ALL'),
			option('PLsecond', 'SOME', 'PUBLIC'),
			option('PLmine', 'ALL'),
			...['LM', 'SE', 'SS', 'WL', 'RDAMVM123', 'VLLM', 'VLWL', ''].map((id) =>
				option(id),
			),
			{
				playlistAddToOptionRenderer: {
					playlistId: 'PLdisabled',
					title: { simpleText: 'no' },
					disabled: true,
				},
			},
		],
	})

	assert.deepEqual(
		Array.from(result, (item) => item.browseId),
		['VLPLmine', 'VLPLsecond'],
	)
	assert.equal(result[0].containsSelectedVideos, 'ALL')
	assert.equal(result[1].containsSelectedVideos, 'SOME')
	assert.equal(result[1].privacyStatus, 'PUBLIC')
	assert.equal(result[0].owned, true)
})

test('editable endpoint is preferred and includes the selected video; fallback requires editor ownership', async () => {
	const { api, calls } = apiWith((endpoint) =>
		endpoint === 'playlist/get_add_to_playlist'
			? { contents: [option('PLmine')] }
			: {},
	)

	assert.equal(
		(await api.getEditableYouTubePlaylists(song.videoId))[0].browseId,
		'VLPLmine',
	)
	assert.deepEqual(calls, [
		{
			endpoint: 'playlist/get_add_to_playlist',
			body: { videoIds: [song.videoId] },
		},
	])

	for (const failure of [false, true]) {
		const fallback = apiWith((endpoint) => {
			if (endpoint === 'playlist/get_add_to_playlist') {
				if (failure) throw new Error('unavailable')

				return {}
			}

			return {
				contents: [
					renderer('PLmine', true),
					renderer('PLother', false),
					...['LM', 'SE', 'SS', 'WL', 'RDmix'].map((id) => renderer(id, true)),
				],
			}
		})

		assert.deepEqual(
			Array.from(
				await fallback.api.getEditableYouTubePlaylists(),
				(item) => item.browseId,
			),
			['VLPLmine'],
		)
		assert.deepEqual(fallback.calls[0].body, {})
	}
})

test('playlist membership reads playable and unavailable IDs across continuations', async () => {
	const { api, parser, calls } = apiWith((_endpoint, body) => {
		if (!body.continuation)
			return {
				contents: {
					musicPlaylistShelfRenderer: {
						contents: [
							{
								musicResponsiveListItemRenderer: {
									playlistItemData: { videoId: song.videoId },
								},
							},
							{
								musicResponsiveListItemRenderer: {
									isPlayable: false,
									playlistItemData: { videoId: 'AAAAAAAAAAA' },
								},
							},
							{
								continuationItemRenderer: {
									continuationEndpoint: {
										continuationCommand: { token: 'page-two' },
									},
								},
							},
						],
					},
				},
			}

		return {
			onResponseReceivedActions: [
				{
					appendContinuationItemsAction: {
						continuationItems: [
							{
								musicResponsiveListItemRenderer: {
									playlistItemData: { videoId: 'BBBBBBBBBBB' },
								},
							},
						],
					},
				},
			],
		}
	})

	assert.deepEqual(
		plain(
			parser.parseYouTubePlaylistMembershipPage({
				contents: {
					musicPlaylistShelfRenderer: {
						contents: [
							{
								musicResponsiveListItemRenderer: {
									playlistItemData: { videoId: song.videoId },
								},
							},
							{
								musicResponsiveListItemRenderer: {
									isPlayable: false,
									playlistItemData: { videoId: 'AAAAAAAAAAA' },
								},
							},
							{
								continuationItemRenderer: {
									continuationEndpoint: {
										continuationCommand: { token: 'page-two' },
									},
								},
							},
						],
					},
				},
			}),
		),
		{
			videoIds: [song.videoId, 'AAAAAAAAAAA'],
			continuation: 'page-two',
		},
	)

	assert.deepEqual(
		plain(
			parser.parseYouTubePlaylistMembershipPage({
				onResponseReceivedActions: [
					{
						appendContinuationItemsAction: {
							continuationItems: [
								{
									musicResponsiveListItemRenderer: {
										playlistItemData: { videoId: 'BBBBBBBBBBB' },
									},
								},
								{
									continuationItemRenderer: {
										continuationEndpoint: {
											continuationCommand: { token: 'page-three' },
										},
									},
								},
							],
						},
					},
				],
			}),
		),
		{ videoIds: ['BBBBBBBBBBB'], continuation: 'page-three' },
	)

	assert.deepEqual(Array.from(await api.getYouTubePlaylistVideoIds('VLLM')), [
		song.videoId,
		'AAAAAAAAAAA',
		'BBBBBBBBBBB',
	])
	assert.deepEqual(calls, [
		{ endpoint: 'browse', body: { browseId: 'VLLM' } },
		{ endpoint: 'browse', body: { continuation: 'page-two' } },
	])

	const repeated = apiWith(() => ({
		contents: {
			musicPlaylistShelfRenderer: {
				contents: [
					{
						continuationItemRenderer: {
							continuationEndpoint: {
								continuationCommand: { token: 'page-two' },
							},
						},
					},
				],
			},
		},
	}))

	await assert.rejects(
		repeated.api.getYouTubePlaylistVideoIds('VLLM'),
		/分页重复/,
	)
})

test('add sends normalized playlist ID and CHECK dedupe action; reports only verified success', async () => {
	const { api, calls } = apiWith(() => ({
		status: 'STATUS_SUCCEEDED',
		playlistEditResults: [
			{ playlistEditVideoAddedResultData: { videoId: song.videoId } },
		],
	}))

	assert.equal(
		(await api.addSongToYouTubePlaylist(song, playlist)).status,
		'added',
	)
	assert.deepEqual(calls, [
		{
			endpoint: 'browse/edit_playlist',
			body: {
				playlistId: 'PLmine',
				actions: [
					{
						action: 'ACTION_ADD_VIDEO',
						addedVideoId: song.videoId,
						dedupeOption: 'DEDUPE_OPTION_CHECK',
					},
				],
			},
		},
	])
	const malformed = apiWith(() => ({}))
	await assert.rejects(
		malformed.api.addSongToYouTubePlaylist(song, playlist),
		/未能确认/,
	)
})

test('HTTP 400 retries once without dedupeOption and still verifies the edit result', async () => {
	const { api, calls } = apiWith((_endpoint, body) => {
		if (body.actions[0].dedupeOption)
			throw new Error('YouTube Music 请求失败（400）')

		return {
			status: 'STATUS_SUCCEEDED',
			playlistEditResults: [
				{ playlistEditVideoAddedResultData: { videoId: song.videoId } },
			],
		}
	})

	assert.equal(
		(await api.addSongToYouTubePlaylist(song, playlist)).status,
		'added',
	)
	assert.equal(calls.length, 2)
	assert.equal(calls[0].body.actions[0].dedupeOption, 'DEDUPE_OPTION_CHECK')
	assert.deepEqual(calls[1], {
		endpoint: 'browse/edit_playlist',
		body: {
			playlistId: 'PLmine',
			actions: [{ action: 'ACTION_ADD_VIDEO', addedVideoId: song.videoId }],
		},
	})

	const malformed = apiWith((_endpoint, body) => {
		if (body.actions[0].dedupeOption) throw new Error('请求失败（400）')

		return {}
	})

	await assert.rejects(
		malformed.api.addSongToYouTubePlaylist(song, playlist),
		/未能确认/,
	)
	assert.equal(malformed.calls.length, 2)
})

test('dedupe compatibility retry is bounded, preserves duplicate results and propagates other failures', async () => {
	const duplicate = apiWith((_endpoint, body) => {
		if (body.actions[0].dedupeOption) throw new Error('请求失败（400）')

		return { actions: [{ confirmDialogEndpoint: {} }] }
	})

	assert.equal(
		(await duplicate.api.addSongToYouTubePlaylist(song, playlist)).status,
		'duplicate',
	)
	assert.equal(duplicate.calls.length, 2)

	for (const message of [
		'请求失败（400）',
		'请求失败（403）',
		'请求失败（500）',
		'Network error',
	]) {
		const failed = apiWith(() => {
			throw new Error(message)
		})

		await assert.rejects(
			failed.api.addSongToYouTubePlaylist(song, playlist),
			(error) => error.message === message,
		)
		assert.equal(failed.calls.length, message.includes('（400）') ? 2 : 1)
	}
})

test('generic bad requests and rejected dedupe options fall back to a plain edit', async () => {
	for (const rejectDedupeOption of [
		() => {
			throw new Error('HTTP 400 Bad Request')
		},
		() => ({
			status: 'STATUS_FAILED',
			error: { message: 'Unsupported dedupeOption' },
		}),
		() => ({ error: { code: 400, status: 'INVALID_ARGUMENT' } }),
	]) {
		const { api, calls } = apiWith((_endpoint, body) =>
			body.actions[0].dedupeOption
				? rejectDedupeOption()
				: { actions: [{ addToToastAction: {} }] },
		)

		assert.equal(
			(await api.addSongToYouTubePlaylist(song, playlist)).status,
			'added',
		)
		assert.deepEqual(
			calls.map(({ body }) => body.actions[0].dedupeOption),
			['DEDUPE_OPTION_CHECK', undefined],
		)
	}
})

test('duplicates, read-only IDs and permission failures have distinct outcomes and no blind retry', async () => {
	for (const response of [
		{ actions: [{ confirmDialogEndpoint: {} }] },
		{
			playlistEditResults: [],
			alerts: [{ text: { simpleText: 'Song already in playlist' } }],
		},
	]) {
		const { api } = apiWith(() => response)
		assert.equal(
			(await api.addSongToYouTubePlaylist(song, playlist)).status,
			'duplicate',
		)
	}

	const { api, calls } = apiWith(() => {
		throw new Error('must not send')
	})

	assert.equal(
		(
			await api.addSongToYouTubePlaylist(song, {
				...playlist,
				containsSelectedVideos: 'ALL',
			})
		).status,
		'duplicate',
	)

	for (const id of ['', 'VL', 'LM', 'VLLM', 'VLSE', 'VLSS', 'VLWL', 'VLRDmix'])
		await assert.rejects(
			api.addSongToYouTubePlaylist(song, { ...playlist, browseId: id }),
			/只读/,
		)
	await assert.rejects(
		api.addSongToYouTubePlaylist(song, { ...playlist, owned: false }),
		/编辑权限/,
	)
	assert.equal(calls.length, 0)
	const forbidden = apiWith(() => ({ error: { message: 'permission denied' } }))
	await assert.rejects(
		forbidden.api.addSongToYouTubePlaylist(song, playlist),
		/编辑权限/,
	)
	assert.equal(forbidden.calls.length, 1)
})

test('create validates trimmed title, privacy/defaults, optional initial song and response playlist ID', async () => {
	const { api, calls } = apiWith(() => ({ playlistId: 'PLnew' }))
	await assert.rejects(api.createYouTubePlaylist({ title: '  ' }), /名称/)
	assert.equal(calls.length, 0)
	const created = await api.createYouTubePlaylist({ title: '  新歌单  ' })
	assert.deepEqual(calls[0], {
		endpoint: 'playlist/create',
		body: { title: '新歌单', description: '', privacyStatus: 'PRIVATE' },
	})
	assert.equal(created.browseId, 'VLPLnew')
	assert.equal(created.owned, true)
	assert.equal(created.coverUrl, null)
	await api.createYouTubePlaylist({
		title: '另一张',
		description: ' 简介 ',
		privacyStatus: 'UNLISTED',
		videoIds: [song.videoId],
	})
	assert.deepEqual(calls[1].body, {
		title: '另一张',
		description: '简介',
		privacyStatus: 'UNLISTED',
		videoIds: [song.videoId],
	})
	assert.equal(
		(
			await apiWith(() => ({
				playlistId: 'VLPLalready',
			})).api.createYouTubePlaylist({ title: '歌单' })
		).browseId,
		'VLPLalready',
	)
	await assert.rejects(
		apiWith(() => ({})).api.createYouTubePlaylist({ title: '歌单' }),
		/未返回/,
	)
})

test('player tag API sends a public metadata request and safely parses only video details', async () => {
	const { api, calls } = apiWith(() => ({
		videoDetails: {
			keywords: ['洛天依'],
			shortDescription: 'Vo. 言和',
			author: 'P主',
		},
	}))

	assert.deepEqual(plain(await api.getYouTubeVideoTags(song.videoId)), {
		title: '',
		keywords: ['洛天依'],
		shortDescription: 'Vo. 言和',
		author: 'P主',
	})
	assert.deepEqual(calls, [
		{ endpoint: 'player', body: { videoId: song.videoId } },
	])
})
