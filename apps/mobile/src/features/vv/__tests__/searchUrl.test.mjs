import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath, pathToFileURL } from 'node:url'
import vm from 'node:vm'

import ts from 'typescript'

const require = createRequire(
	new URL('../../../../package.json', import.meta.url),
)

const modules = new Map()

function load(file) {
	if (modules.has(file)) return modules.get(file)
	const module = { exports: {} }

	const code = ts.transpileModule(readFileSync(file, 'utf8'), {
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ES2022,
		},
	}).outputText

	vm.runInNewContext(code, {
		module,
		exports: module.exports,
		URL,
		Error,
		require: (name) =>
			name.startsWith('@/')
				? load(
						fileURLToPath(
							new URL(`../../../${name.slice(2)}.ts`, import.meta.url),
						),
					)
				: name.startsWith('.')
					? load(fileURLToPath(new URL(`${name}.ts`, pathToFileURL(file))))
					: require(name),
	})
	modules.set(file, module.exports)

	return module.exports
}

const { parseSearchInput, matchSearchInput } = load(
	fileURLToPath(new URL('../searchUrl.ts', import.meta.url)),
)

const { collectYouTubeCollectionSongs } = load(
	fileURLToPath(
		new URL('../../youtube/youtubePlaylistPagination.ts', import.meta.url),
	),
)

const { Tabs, resolveLibraryTab } = load(
	fileURLToPath(new URL('../libraryNavigation.ts', import.meta.url)),
)

const plain = (value) => JSON.parse(JSON.stringify(value))
const videoId = 'MTXs3LIAE24'

for (const host of [
	'youtube.com',
	'www.youtube.com',
	'm.youtube.com',
	'music.youtube.com',
]) {
	test(`${host} watch links identify songs, including links inside playlists`, () => {
		for (const suffix of ['', '&list=PL_vocaloid-123&index=3']) {
			assert.deepEqual(
				plain(parseSearchInput(`https://${host}/watch?v=${videoId}${suffix}`)),
				{ type: 'YOUTUBE_VIDEO', videoId },
			)
		}
	})
	test(`${host} playlist and channel links`, () => {
		assert.deepEqual(
			plain(parseSearchInput(`https://${host}/playlist?list=PL_vocaloid-123`)),
			{ type: 'YOUTUBE_PLAYLIST', browseId: 'VLPL_vocaloid-123' },
		)
		assert.deepEqual(
			plain(parseSearchInput(`https://${host}/channel/UC_miku-39/`)),
			{ type: 'YOUTUBE_CHANNEL', channelId: 'UC_miku-39' },
		)
	})
}

test('short links, Shorts, scheme-less and pasted share text preserve video IDs', () => {
	for (const url of [
		`https://youtu.be/${videoId}?si=share&t=39`,
		`youtu.be/${videoId}`,
		`https://www.youtube.com/shorts/${videoId}?feature=share`,
		`https://m.youtube.com/shorts/${videoId}/`,
		`music.youtube.com/watch?v=${videoId}`,
		`【分享歌曲】 https://music.youtube.com/watch?v=${videoId}。`,
	])
		assert.deepEqual(plain(parseSearchInput(url)), {
			type: 'YOUTUBE_VIDEO',
			videoId,
		})
})

test('playlist prefix is added exactly once and liked songs remain VLLM', () => {
	for (const [list, browseId] of [
		['PL123_-', 'VLPL123_-'],
		['VLPL123_-', 'VLPL123_-'],
		['LM', 'VLLM'],
		['OLAK5uy_test', 'VLOLAK5uy_test'],
	]) {
		assert.deepEqual(
			plain(
				parseSearchInput(`https://music.youtube.com/playlist?list=${list}`),
			),
			{ type: 'YOUTUBE_PLAYLIST', browseId },
		)
	}
})

test('invalid IDs, malformed lists, lookalike domains and non-channel paths stay ordinary search', () => {
	for (const query of [
		'https://youtube.com/watch?v=short',
		`https://youtube.com/watch?v=${videoId}extra`,
		'https://youtube.com/watch?v=invalid%20id!',
		'https://youtube.com/playlist',
		'https://youtube.com/playlist?list=',
		'https://youtube.com/playlist?list=VL',
		'https://youtube.com/playlist?list=PL%2Finvalid',
		`https://youtube.com.evil.example/watch?v=${videoId}`,
		`https://notyoutube.com/watch?v=${videoId}`,
		`https://youtu.be/${videoId}/extra`,
		'https://youtube.com/channel/not-a-channel',
		'https://youtube.com/@miku',
		videoId,
		'  洛天依 原创  ',
	])
		assert.deepEqual(plain(parseSearchInput(query)), {
			type: 'SEARCH',
			query: query.trim(),
		})
})

test('BV, AV, mobile Bilibili video and share text retain existing strategies', () => {
	for (const query of [
		'BV17x411w7KC',
		'bv17x411w7KC',
		'av170001',
		'https://www.bilibili.com/video/BV17x411w7KC?p=2',
		'https://m.bilibili.com/video/av170001',
		'【歌曲】 BV17x411w7KC 分享',
		'分享 https://www.bilibili.com/video/BV17x411w7KC。',
	]) {
		assert.deepEqual(plain(parseSearchInput(query)), {
			type: 'BVID',
			bvid: 'BV17x411w7KC',
		})
	}

	assert.equal(parseSearchInput('av0').type, 'AV_PARSE_ERROR')
	assert.equal(
		parseSearchInput('av99999999999999999999999').type,
		'AV_PARSE_ERROR',
	)
})

test('Bilibili uploader, favorite folder, collection and series links remain compatible', () => {
	for (const [query, expected] of [
		['https://space.bilibili.com/12345', { type: 'UPLOADER', mid: '12345' }],
		[
			'https://space.bilibili.com/12345/upload/video',
			{ type: 'UPLOADER', mid: '12345' },
		],
		['https://m.bilibili.com/space/12345', { type: 'UPLOADER', mid: '12345' }],
		[
			'https://space.bilibili.com/12345/favlist?fid=900',
			{ type: 'FAVORITE', id: '900' },
		],
		[
			'https://www.bilibili.com/medialist/detail/ml900?fid=900&ctype=11',
			{ type: 'FAVORITE', id: '900' },
		],
		[
			'https://www.bilibili.com/medialist/play/123?fid=900&ctype=21',
			{ type: 'COLLECTION', id: '900' },
		],
		[
			'https://space.bilibili.com/12345/lists/900',
			{ type: 'COLLECTION', id: '900' },
		],
		[
			'https://space.bilibili.com/12345/lists/900?type=series',
			{ type: 'SERIES', id: '900' },
		],
		[
			'https://space.bilibili.com/12345/lists/',
			{ type: 'UPLOADER', mid: '12345' },
		],
	])
		assert.deepEqual(plain(parseSearchInput(query)), expected)
})

test('b23 redirect transport is injected and reruns full parsing for every target type', async () => {
	for (const target of [
		'https://www.bilibili.com/video/BV17x411w7KC',
		'https://space.bilibili.com/123/lists/456?type=series',
		'https://space.bilibili.com/123/favlist?fid=456',
		'https://space.bilibili.com/123',
		`https://music.youtube.com/watch?v=${videoId}`,
	]) {
		const calls = []

		const result = await matchSearchInput(
			'【分享】 https://b23.tv/abc。',
			async (url) => {
				calls.push(url)

				return target
			},
		)

		assert.deepEqual(calls, ['https://b23.tv/abc'])
		assert.deepEqual(plain(result), plain(parseSearchInput(target)))
	}

	let resolved = false
	assert.equal(
		(
			await matchSearchInput('洛天依', async () => {
				resolved = true

				return ''
			})
		).type,
		'SEARCH',
	)
	assert.equal(resolved, false)
})

test('b23 failures and unrecognized redirects retain explicit fallback strategies', async () => {
	const failed = await matchSearchInput('b23.tv/abc', async () => {
		throw new Error('network offline')
	})

	assert.equal(failed.type, 'B23_RESOLVE_ERROR')
	assert.equal(failed.error.message, 'network offline')

	const missing = await matchSearchInput(
		'b23.tv/abc',
		async () => 'https://www.bilibili.com/',
	)

	assert.deepEqual(plain(missing), {
		type: 'B23_NO_BVID_ERROR',
		query: 'b23.tv/abc',
		resolvedUrl: 'https://www.bilibili.com/',
	})
})

const collection = {
	kind: 'playlist',
	browseId: 'VLPLtest',
	params: 'collection-params',
	title: '初音未来',
	subtitle: '',
	coverUrl: null,
}

const song = (index) => ({
	kind: 'song',
	videoId: String(index).padStart(11, '0'),
	title: `歌曲 ${index}`,
	artistName: '初音未来',
	artistUrl: 'UCMiku',
	duration: 180,
	coverUrl: null,
})

const page = (items, continuation = null) => ({
	shelves: [],
	chips: [],
	items,
	continuation,
})

test('collection pagination forwards browse ID and params, deduplicates songs and preserves order', async () => {
	const calls = []
	const first = song(1)

	const result = await collectYouTubeCollectionSongs(
		collection,
		async (...args) => {
			calls.push(args)

			return args[1] === null
				? page([first, collection, song(2)], 'second')
				: page([song(2), song(3)])
		},
	)

	assert.deepEqual(calls, [
		['VLPLtest', null, 'collection-params'],
		['VLPLtest', 'second', 'collection-params'],
	])
	assert.deepEqual(
		Array.from(result, (item) => item.videoId),
		[song(1).videoId, song(2).videoId, song(3).videoId],
	)
	assert.equal(result[0], first)
})

test('collection pagination stops repeated tokens and cycles, even across empty pages', async () => {
	const calls = []

	const result = await collectYouTubeCollectionSongs(
		collection,
		async (_id, cursor) => {
			calls.push(cursor)

			if (cursor === null) return page([song(1)], 'A')

			if (cursor === 'A') return page([], 'B')

			return page([song(2)], 'A')
		},
	)

	assert.deepEqual(calls, [null, 'A', 'B'])
	assert.equal(result.length, 2)
	let repeatedCalls = 0
	await collectYouTubeCollectionSongs(collection, async () => {
		repeatedCalls++

		return page([], 'same')
	})
	assert.equal(repeatedCalls, 2)
})

test('import collector continues through empty pages and handles empty collections', async () => {
	let calls = 0

	const result = await collectYouTubeCollectionSongs(collection, async () =>
		++calls === 1 ? page([], 'next') : page([song(1)]),
	)

	assert.equal(result.length, 1)
	assert.equal(calls, 2)
	assert.equal(
		(await collectYouTubeCollectionSongs(collection, async () => page([])))
			.length,
		0,
	)
})

test('import collector enforces 500 unique songs and never fetches beyond the cap', async () => {
	for (const requested of [undefined, 900]) {
		let calls = 0

		const result = await collectYouTubeCollectionSongs(
			collection,
			async () => {
				const offset = calls++ * 300

				return page(
					Array.from({ length: 300 }, (_, index) => song(index + offset)),
					`page-${calls}`,
				)
			},
			{ limit: requested },
		)

		assert.equal(result.length, 500)
		assert.equal(new Set(Array.from(result, (item) => item.videoId)).size, 500)
		assert.equal(calls, 2)
	}
})

test('import collector supports smaller limits and counts unique songs rather than duplicates', async () => {
	let calls = 0

	const result = await collectYouTubeCollectionSongs(
		collection,
		async () =>
			++calls === 1
				? page([song(1), song(1), song(2)], 'next')
				: page([song(2), song(3), song(4)], 'unused'),
		{ limit: 3 },
	)

	assert.deepEqual(
		Array.from(result, (item) => item.videoId),
		[song(1).videoId, song(2).videoId, song(3).videoId],
	)
	assert.equal(calls, 2)
})

test('import collector propagates network errors and observes cancellation before and after a request', async () => {
	await assert.rejects(
		collectYouTubeCollectionSongs(collection, async () => {
			throw new Error('offline')
		}),
		/offline/,
	)
	const before = new AbortController()
	before.abort(new Error('cancelled before request'))
	let calls = 0
	await assert.rejects(
		collectYouTubeCollectionSongs(
			collection,
			async () => {
				calls++

				return page([])
			},
			{ signal: before.signal },
		),
		/cancelled before/,
	)
	assert.equal(calls, 0)
	const during = new AbortController()
	await assert.rejects(
		collectYouTubeCollectionSongs(
			collection,
			async () => {
				during.abort(new Error('cancelled during request'))

				return page([song(1)])
			},
			{ signal: during.signal },
		),
		/cancelled during/,
	)
})

test('import collector bounds endlessly advancing empty pagination', async () => {
	let calls = 0
	await assert.rejects(
		collectYouTubeCollectionSongs(collection, async () =>
			page([], `token-${++calls}`),
		),
		/分页过多/,
	)
	assert.equal(calls, 100)
})

test('legacy library route numbers and exported Tabs keep their original destinations', () => {
	assert.equal(Tabs.Local, 0)
	assert.equal(Tabs.Favorite, 1)
	assert.equal(Tabs.Collection, 2)
	assert.equal(Tabs.MultiPage, 3)
	assert.equal(Tabs.YouTube, 4)

	const expected = [
		[0, 'favorite'],
		[1, 'favorite'],
		[1, 'collection'],
		[1, 'multiPage'],
		[2, 'favorite'],
	]

	for (const [number, [index, bilibiliTab]] of expected.entries()) {
		assert.deepEqual(plain(resolveLibraryTab(String(number), true)), {
			index,
			bilibiliTab,
		})
	}

	assert.equal(resolveLibraryTab('4', false).index, 0)

	for (const invalid of ['-1', '5', 'text', '1.5', ''])
		assert.equal(resolveLibraryTab(invalid, true), null)
})

const { searchYouTubeMusicPage, nextYouTubeSearchCursor } = load(
	fileURLToPath(
		new URL('../../youtube/youtubeSearchPagination.ts', import.meta.url),
	),
)

test('rich search keeps song and collection results without calling fallback', async () => {
	let fallbackCalls = 0
	const rich = page([song(1), collection], 'rich-next')

	const result = await searchYouTubeMusicPage(
		'初音未来',
		{ source: 'rich', cursor: null },
		async () => rich,
		async () => {
			fallbackCalls++

			return page([])
		},
	)

	assert.equal(result.searchSource, 'rich')
	assert.equal(result.items, rich.items)
	assert.equal(result.continuation, 'rich-next')
	assert.equal(fallbackCalls, 0)
})

test('empty rich search falls back to native songs and retains collection matches', async () => {
	const shelves = [{ title: '专辑', items: [collection] }]
	const calls = []

	const result = await searchYouTubeMusicPage(
		'初音未来',
		{ source: 'rich', cursor: 'rich-token' },
		async () => ({ ...page([collection], 'unused-rich'), shelves }),
		async (...args) => {
			calls.push(args)

			return page([song(1)], 'native-next')
		},
	)

	assert.deepEqual(calls, [['初音未来', null]])
	assert.equal(result.searchSource, 'fallback')
	assert.equal(result.shelves, shelves)
	assert.equal(result.items[0], collection)
	assert.equal(result.items[1].kind, 'song')
	assert.equal(result.continuation, 'native-next')
})

test('rich search failures fall back, while fallback pagination stays on its endpoint', async () => {
	let richCalls = 0
	const calls = []

	const fetchRich = async () => {
		richCalls++
		throw new Error('rich unavailable')
	}

	const fetchFallback = async (...args) => {
		calls.push(args)

		return page([song(1)], 'native-next')
	}

	const first = await searchYouTubeMusicPage(
		'miku',
		{ source: 'rich', cursor: null },
		fetchRich,
		fetchFallback,
	)

	const next = nextYouTubeSearchCursor(first, [
		{ source: 'rich', cursor: null },
	])

	await searchYouTubeMusicPage('miku', next, fetchRich, fetchFallback)
	assert.deepEqual(calls, [
		['miku', null],
		['miku', 'native-next'],
	])
	assert.equal(richCalls, 1)
	assert.equal(nextYouTubeSearchCursor(first, [next]), undefined)
	assert.equal(
		nextYouTubeSearchCursor({ ...first, continuation: null }, []),
		undefined,
	)
	await assert.rejects(
		searchYouTubeMusicPage(
			'miku',
			{ source: 'rich', cursor: null },
			fetchRich,
			async () => {
				throw new Error('both unavailable')
			},
		),
		/both unavailable/,
	)
})

test('rich and fallback tokens have separate identities and cyclic rich cursors terminate', () => {
	const result = { ...page([], 'token'), searchSource: 'fallback' }
	assert.deepEqual(
		plain(
			nextYouTubeSearchCursor(result, [{ source: 'rich', cursor: 'token' }]),
		),
		{ source: 'fallback', cursor: 'token' },
	)
	assert.equal(
		nextYouTubeSearchCursor({ ...result, searchSource: 'rich' }, [
			{ source: 'rich', cursor: null },
			{ source: 'rich', cursor: 'token' },
		]),
		undefined,
	)
})

const headerText = (value) => ({ runs: [{ text: value }] })

test('collection headers retain Hero metadata and subscription state without injecting header videos', () => {
	const { parseYouTubeBrowsePage } = load(
		fileURLToPath(new URL('../../youtube/parsers.ts', import.meta.url)),
	)

	const result = parseYouTubeBrowsePage({
		header: {
			musicImmersiveHeaderRenderer: {
				title: headerText('初音未来'),
				subtitle: headerText('歌手'),
				secondSubtitle: headerText('39 首歌曲'),
				thumbnail: {
					thumbnails: [{ url: 'https://example.com/hero.jpg', width: 600 }],
				},
				subscriptionButton: { subscribeButtonRenderer: { subscribed: true } },
				musicTwoRowItemRenderer: {
					title: headerText('header video'),
					navigationEndpoint: { watchEndpoint: { videoId } },
				},
			},
		},
		contents: { musicPlaylistShelfRenderer: { contents: [] } },
	})

	assert.deepEqual(plain(result.header), {
		title: '初音未来',
		subtitle: '歌手 · 39 首歌曲',
		coverUrl: 'https://example.com/hero.jpg',
		saved: true,
	})
	assert.equal(result.items.length, 0)

	const album = parseYouTubeBrowsePage({
		header: {
			musicResponsiveHeaderRenderer: {
				title: headerText('专辑'),
				buttons: [{ likeButtonRenderer: { likeStatus: 'LIKE' } }],
			},
		},
		contents: {},
	})

	assert.equal(album.header.saved, true)
})
