import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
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
		require: (name) => {
			if (name.startsWith('@/'))
				return load(
					fileURLToPath(
						new URL(`../../../${name.slice(2)}.ts`, import.meta.url),
					),
				)

			if (name.startsWith('.'))
				return load(fileURLToPath(new URL(`${name}.ts`, `file://${file}`)))

			return require(name)
		},
	})
	modules.set(file, module.exports)

	return module.exports
}

const {
	TARGET_ITEMS_PER_PAGE,
	MAX_AUTO_FETCH_PAGES,
	fetchYouTubeDynamicPageWith: fetchPage,
	parseYouTubeArtistDynamicPage,
	mapBilibiliDynamicEntry,
	mergeDynamicFeeds,
	interleaveFollowedCreators,
	resolveDynamicSources,
	getNextDynamicCursor,
} = load(fileURLToPath(new URL('../dynamicFeedLogic.ts', import.meta.url)))

const now = Date.UTC(2026, 11, 2, 12)
const HOUR = 60 * 60 * 1000

const followedArtist = {
	kind: 'artist',
	browseId: 'UCdeco',
	title: 'DECO*27',
	coverUrl: 'https://avatar/deco',
	subtitle: '',
}

const artists = () => ({
	artists: [followedArtist],
	ids: new Set(['UCdeco']),
	names: new Set(['deco*27']),
	avatarByChannelId: new Map([['UCdeco', 'https://avatar/fallback']]),
})

const creator = {
	key: 'youtube::UCdeco',
	source: 'youtube',
	id: 'UCdeco',
	youtubeBrowseId: 'UCdeco',
	name: 'DECO*27',
	avatarUrl: 'https://avatar/fallback',
}

const song = (id, overrides = {}) => ({
	kind: 'song',
	videoId: id,
	title: '初音ミク 新曲',
	artistName: 'DECO*27',
	artistChannelId: 'UCdeco',
	artistUrl: 'https://music.youtube.com/channel/UCdeco',
	coverUrl: 'https://cover/song',
	duration: 180,
	mediaKind: 'mv',
	publishedAtEstimate: now - HOUR,
	publishedTimeText: '1小时前',
	viewCountText: '10万次观看',
	...overrides,
})

const page = (items = [], continuation = null, shelves = []) => ({
	items,
	continuation,
	shelves,
	chips: [],
})

const noise = (prefix) =>
	Array.from({ length: 10 }, (_, index) =>
		song(`${prefix}${index}`, {
			title: '雑談 配信アーカイブ',
			mediaKind: 'live',
		}),
	)

const songs = (prefix, length) =>
	Array.from({ length }, (_, index) => song(`${prefix}${index}`))

const options = (overrides = {}) => ({
	cursor: null,
	filterNoise: true,
	now,
	...overrides,
})

function engine(pages, releases = page(), artistPages = new Map()) {
	const calls = []
	const artistBrowseCalls = []
	let releaseCalls = 0
	let artistCalls = 0

	return {
		calls,
		artistBrowseCalls,
		get releaseCalls() {
			return releaseCalls
		},
		get artistCalls() {
			return artistCalls
		},
		dependencies: {
			browse: async (id, cursor) => {
				if (id !== 'FEsubscriptions') {
					artistBrowseCalls.push({ id, cursor })

					return artistPages.get(cursor) ?? page()
				}

				calls.push({ id, cursor })
				const result = pages.get(cursor)
				assert(result, `Unexpected cursor: ${cursor}`)

				return result
			},
			newReleases: async () => {
				releaseCalls++

				return releases
			},
			subscribedArtists: async () => {
				artistCalls++

				return artists()
			},
		},
	}
}

const ids = (entries) => Array.from(entries, (entry) => entry.id)

void test('subscription feed crosses a noisy page and preserves metadata within its two-page budget', async () => {
	assert.equal(TARGET_ITEMS_PER_PAGE, 10)
	assert.equal(MAX_AUTO_FETCH_PAGES, 2)

	const api = engine(
		new Map([
			[null, page(noise('noise'), 'p2')],
			[
				'p2',
				page(
					[
						...noise('noise2'),
						...songs('a', 3),
						...songs('b', 8),
						song('stranger', {
							artistName: 'Someone',
							artistChannelId: 'UCother',
							artistUrl: '',
						}),
					],
					'p3',
				),
			],
		]),
	)

	const result = await fetchPage(api.dependencies, options())
	assert.equal(api.calls.length, 2)
	assert.equal(result.items.length, 11)
	assert.equal(result.continuation, 'p3')
	assert.deepEqual(Array.from(result.consumedCursors), ['p2'])
	assert.equal(api.artistBrowseCalls.length, 0)
	assert.equal(result.items[0].authorAvatarUrl, 'https://avatar/fallback')
	assert.equal(result.items[0].track.artistAvatarUrl, 'https://avatar/fallback')
	assert.equal(result.items[0].publishedAtMs, now - HOUR)
	assert.equal(result.items[0].viewCountText, '10万次观看')
	assert.equal(result.items[0].mediaKind, 'mv')
	assert(result.items[0].badges.includes('日V'))
})

void test('automatic filling stops after two subscription requests and returns an unconsumed next cursor', async () => {
	const api = engine(
		new Map([
			[null, page(noise('n1'), 'p2')],
			['p2', page(noise('n2'), 'p3')],
			['p3', page(noise('n3'), 'p4')],
			['p4', page(songs('a', 2), 'p5')],
		]),
	)

	const result = await fetchPage(api.dependencies, options())
	assert.equal(api.calls.length, 2)
	assert.equal(result.items.length, 0)
	assert.equal(result.continuation, 'p3')
	assert.deepEqual(api.artistBrowseCalls, [{ id: 'UCdeco', cursor: null }])
})

void test('repeated continuation cycles and self-repeating subsequent cursors terminate safely', async () => {
	const api = engine(
		new Map([
			[null, page(songs('a', 2), 'p2')],
			['p2', page(songs('b', 2), 'p2')],
		]),
	)

	const result = await fetchPage(api.dependencies, options())
	assert.equal(api.calls.length, 2)
	assert.equal(result.continuation, null)
	const next = engine(new Map([['cursor', page(songs('a', 1), 'cursor')]]))
	assert.equal(
		(await fetchPage(next.dependencies, options({ cursor: 'cursor' })))
			.continuation,
		null,
	)
	assert.equal(next.calls.length, 1)
	assert.equal(next.releaseCalls, 0)
})

void test('duplicate songs never count toward the page filling target', async () => {
	const api = engine(
		new Map([
			[
				null,
				page(
					Array.from({ length: 15 }, () => song('same')),
					'p2',
				),
			],
			['p2', page(songs('unique', 9), 'p3')],
		]),
	)

	const result = await fetchPage(api.dependencies, options())
	assert.equal(api.calls.length, 2)
	assert.equal(result.items.length, 10)
	assert.equal(result.continuation, 'p3')
})

void test('disabling noise filtering retains followed live/short uploads while still rejecting other channels', async () => {
	const api = engine(
		new Map([
			[
				null,
				page([
					song('live', { mediaKind: 'live', title: '雑談' }),
					song('short', { mediaKind: 'short' }),
					song('other', {
						artistName: 'Other',
						artistChannelId: 'UCother',
						artistUrl: '',
					}),
				]),
			],
		]),
	)

	const result = await fetchPage(
		api.dependencies,
		options({ filterNoise: false }),
	)

	assert.deepEqual(ids(result.items), ['youtube::live', 'youtube::short'])
})

void test('first-page releases match followed credits, include Topic tracks, albums and playlists, and deduplicate', async () => {
	const releaseSong = song('topic', {
		artistChannelId: 'UCtopic',
		artistName: 'DECO*27 - Topic',
		artistUrl: '',
	})

	const album = {
		kind: 'album',
		browseId: 'MPREalbum',
		title: '新专辑',
		subtitle: '专辑 • DECO*27 • 2026',
		coverUrl: null,
	}

	const playlist = {
		...album,
		kind: 'playlist',
		browseId: 'VLplaylist',
		title: '新歌单',
	}

	const api = engine(
		new Map([[null, page([song('duplicate')])]]),
		page([
			song('duplicate'),
			releaseSong,
			album,
			album,
			playlist,
			{ ...album, browseId: 'unfollowed', subtitle: 'Other Artist' },
			song('noise', { title: '雑談' }),
		]),
	)

	const result = await fetchPage(api.dependencies, options())
	assert.equal(api.releaseCalls, 1)
	assert.equal(result.items.length, 4)
	assert.equal(api.artistBrowseCalls.length, 0)
	assert(result.items.every((entry) => entry.badges.includes('新发行')))
	assert.equal(
		result.items.find((entry) => entry.id === 'youtube::duplicate')
			.publishedAtMs,
		now - HOUR,
	)
	assert.equal(
		result.items.find((entry) => entry.id === 'youtube::topic').authorId,
		'UCdeco',
	)
	assert.equal(
		result.items.find((entry) => entry.collection?.kind === 'album').actionText,
		'发布了新专辑',
	)
	assert.equal(
		result.items.find((entry) => entry.collection?.kind === 'playlist')
			.actionText,
		'发布了新歌单',
	)
	assert.equal(
		result.items.find((entry) => entry.id === 'youtube::topic').actionText,
		'发布了新单曲',
	)
})

void test('release failure leaves subscription timeline usable and both requests start in parallel', async () => {
	const calls = []
	let resolveFeed

	const feed = new Promise((resolve) => {
		resolveFeed = resolve
	})

	const dependencies = {
		subscribedArtists: async () => artists(),
		browse: () => {
			calls.push('subscriptions')

			return feed
		},
		newReleases: async () => {
			calls.push('releases')
			throw new Error('offline')
		},
	}

	const pending = fetchPage(dependencies, options())
	await new Promise((resolve) => setImmediate(resolve))
	assert.deepEqual(calls, ['subscriptions', 'releases'])
	resolveFeed(page([song('ok')]))
	assert.deepEqual(ids((await pending).items), ['youtube::ok'])
})

void test('sparse first page fetches at most four artist pages concurrently and merges sorted unique releases despite an artist failure', async () => {
	const list = artists()
	list.artists = Array.from({ length: 5 }, (_, index) => ({
		...followedArtist,
		browseId: index === 0 ? followedArtist.browseId : `UCartist${index}`,
		title: index === 0 ? followedArtist.title : `Artist ${index}`,
	}))
	const requests = []
	const resolvers = new Map()

	const album = {
		kind: 'album',
		browseId: 'MPREartist',
		title: '新专辑',
		subtitle: 'Album • 2026',
		coverUrl: null,
	}

	const pending = fetchPage(
		{
			subscribedArtists: async () => list,
			newReleases: async () => page([song('release')]),
			browse: (id, cursor) => {
				assert.equal(cursor, null)

				if (id === 'FEsubscriptions')
					return Promise.resolve(page([song('existing')]))
				requests.push(id)

				return new Promise((resolve, reject) =>
					resolvers.set(id, { resolve, reject }),
				)
			},
		},
		options(),
	)

	await new Promise((resolve) => setImmediate(resolve))
	assert.deepEqual(requests, ['UCdeco', 'UCartist1', 'UCartist2', 'UCartist3'])
	resolvers
		.get('UCdeco')
		.resolve(
			page([
				song('existing', { publishedAtEstimate: now }),
				song('latest', { publishedAtEstimate: now - 1000 }),
			]),
		)
	resolvers.get('UCartist1').reject(new Error('one artist offline'))
	resolvers.get('UCartist2').resolve(
		page([], null, [
			{
				title: '最新发行',
				items: [album, album, song('noise', { title: '雑談' })],
			},
			{ title: 'Related artists', items: [song('unrelated')] },
		]),
	)
	resolvers
		.get('UCartist3')
		.resolve(page([song('older', { publishedAtEstimate: now - 2 * HOUR })]))

	const result = await pending
	assert.deepEqual(ids(result.items), [
		'youtube::latest',
		'youtube::existing',
		'youtube::release',
		'youtube::older',
		'youtube::album:MPREartist',
	])
	assert.equal(result.items[0].authorId, 'UCdeco')
	assert.equal(result.items[1].authorId, 'UCdeco')
	assert.equal(result.items[1].publishedAtMs, now - HOUR)
	assert.equal(result.items[4].authorId, 'UCartist2')
	assert.equal(result.continuation, null)
})

void test('artist fallback is skipped for subsequent pages and empty following lists', async () => {
	const subsequent = engine(new Map([['next', page()]]))
	await fetchPage(subsequent.dependencies, options({ cursor: 'next' }))
	assert.equal(subsequent.artistBrowseCalls.length, 0)
	assert.equal(subsequent.releaseCalls, 0)

	const empty = engine(new Map([[null, page()]]))
	empty.dependencies.subscribedArtists = async () => ({
		artists: [],
		ids: new Set(),
		names: new Set(),
		avatarByChannelId: new Map(),
	})
	assert.equal((await fetchPage(empty.dependencies, options())).items.length, 0)
	assert.equal(empty.artistBrowseCalls.length, 0)
})

void test('cancellation while optional artist pages settle aborts instead of returning partial results', async () => {
	const controller = new AbortController()
	let completeArtist
	const api = engine(new Map([[null, page()]]))
	const browse = api.dependencies.browse
	api.dependencies.browse = (id, cursor) =>
		id === 'FEsubscriptions'
			? browse(id, cursor)
			: new Promise((resolve) => {
					completeArtist = resolve
				})

	const pending = fetchPage(
		api.dependencies,
		options({ signal: controller.signal }),
	)

	await new Promise((resolve) => setImmediate(resolve))
	controller.abort()
	completeArtist(page([song('late')]))
	await assert.rejects(pending, { name: 'AbortError' })
})

void test('primary feed failures and cancellation propagate, optional release success cannot hide them', async () => {
	const failure = new Error('subscriptions unavailable')
	await assert.rejects(
		fetchPage(
			{
				subscribedArtists: async () => artists(),
				browse: async () => {
					throw failure
				},
				newReleases: async () => page([song('release')]),
			},
			options(),
		),
		(error) => error === failure,
	)
	const controller = new AbortController()
	controller.abort()
	const api = engine(new Map())
	await assert.rejects(
		fetchPage(api.dependencies, options({ signal: controller.signal })),
		{ name: 'AbortError' },
	)
	assert.equal(api.calls.length, 0)
})

void test('artist matching prefers exact channel identity and never matches partial names', async () => {
	const list = artists()
	list.artists.unshift({ ...followedArtist, browseId: 'UCother', title: 'Eve' })
	list.ids.add('UCother')
	list.names.add('eve')

	const api = engine(
		new Map([
			[
				null,
				page([
					song('channel', { artistName: 'Eve' }),
					song('false-match', {
						artistChannelId: 'UCnone',
						artistName: 'Every Day',
						artistUrl: '',
					}),
				]),
			],
		]),
	)

	api.dependencies.subscribedArtists = async () => list
	const result = await fetchPage(api.dependencies, options())
	assert.equal(result.items.length, 1)
	assert.equal(result.items[0].authorId, 'UCdeco')
})

void test('single-artist mode directly browses artist releases/videos and preserves pagination', async () => {
	const album = {
		kind: 'album',
		browseId: 'MPREalbum',
		title: 'アルバム',
		subtitle: '',
		coverUrl: null,
	}

	const contents = [
		song('mv'),
		song('single', { section: '最新发行', mediaKind: 'song' }),
		song('live', { mediaKind: 'live' }),
		song('short', { mediaKind: 'short' }),
		song('talk', { title: '雑談' }),
		album,
		followedArtist,
	]

	const artistPage = page(contents, 'artist-next', [
		{ title: '最新发行', items: contents },
		{ title: 'Related artists', items: [song('unrelated')] },
	])

	const api = engine(new Map(), page(), new Map([[null, artistPage]]))
	const result = await fetchPage(api.dependencies, options({ creator }))
	assert.deepEqual(api.artistBrowseCalls, [{ id: 'UCdeco', cursor: null }])
	assert.equal(api.calls.length, 0)
	assert.equal(api.artistCalls, 0)
	assert.equal(api.releaseCalls, 0)
	assert.equal(result.continuation, 'artist-next')
	assert.deepEqual(
		new Set(ids(result.items)),
		new Set(['youtube::mv', 'youtube::single', 'youtube::album:MPREalbum']),
	)
	assert.equal(
		result.items.find((entry) => entry.id === 'youtube::single').actionText,
		'发布了新单曲',
	)
	assert.equal(
		parseYouTubeArtistDynamicPage(artistPage, creator, false, now).length,
		6,
	)

	const next = engine(
		new Map(),
		page(),
		new Map([['artist-next', page([song('next')], 'artist-next')]]),
	)

	assert.equal(
		(
			await fetchPage(
				next.dependencies,
				options({ creator, cursor: 'artist-next' }),
			)
		).continuation,
		null,
	)
})

function bilibili(
	title = '普通的音乐新曲',
	duration = '03:30',
	overrides = {},
) {
	return {
		id_str: '123',
		visible: true,
		type: 'DYNAMIC_TYPE_AV',
		modules: {
			module_author: {
				mid: 42,
				name: 'P主',
				face: 'https://avatar/b',
				pub_ts: (now - HOUR) / 1000,
				pub_time: '1小时前',
				pub_action: '投稿了视频',
			},
			module_dynamic: {
				desc: { text: '正文与介绍' },
				major: {
					type: 'MAJOR_TYPE_ARCHIVE',
					archive: {
						aid: '170001',
						bvid: 'BV17x411w7KC',
						cover: '//cover/b',
						title,
						desc: '歌曲介绍',
						duration_text: duration,
						stat: { play: '1.2万', danmaku: '10' },
						type: 1,
						jump_url: '',
					},
				},
			},
			module_stat: {
				like: { status: true, count: 10, forbidden: false },
				comment: { count: 3, forbidden: false },
				forward: { count: 0, forbidden: false },
			},
		},
		...overrides,
	}
}

void test('Bilibili mapping preserves interactions, timestamp, content and playable unified track', () => {
	const raw = bilibili('【洛天依原创】新曲')
	const result = mapBilibiliDynamicEntry(raw)
	assert.equal(result.rawBilibili, raw)
	assert.equal(result.publishedAtMs, raw.modules.module_author.pub_ts * 1000)
	assert.equal(result.textContent, '正文与介绍')
	assert.equal(result.authorId, '42')
	assert.equal(result.track.uniqueKey, 'bilibili::BV17x411w7KC')
	assert.equal(result.track.duration, 210)
	assert.equal(result.track.coverUrl, 'https://cover/b')
	assert.equal(result.viewCountText, '1.2万')
	assert(result.badges.includes('中V'))
})

void test('Bilibili filters non-video, explicit noise and long non-album videos; switch restores them', () => {
	for (const title of [
		'直播回放',
		'雑談',
		'杂谈',
		'教程',
		'开箱',
		'抽奖',
		'Unboxing',
		'live stream',
		'Giveaway',
	]) {
		assert.equal(mapBilibiliDynamicEntry(bilibili(title)), null, title)
		assert(
			mapBilibiliDynamicEntry(bilibili(title), { filterNoise: false }),
			title,
		)
	}

	assert.equal(mapBilibiliDynamicEntry(bilibili('普通视频', '15:01')), null)
	const raw = bilibili()
	delete raw.modules.module_dynamic.major
	assert.equal(mapBilibiliDynamicEntry(raw), null)
	assert.equal(
		mapBilibiliDynamicEntry(raw, { filterNoise: false }).track,
		undefined,
	)
	assert.equal(
		mapBilibiliDynamicEntry(bilibili('新曲', '03:00', { visible: false }), {
			filterNoise: false,
		}),
		null,
	)
})

void test('ordinary Chinese/Japanese and unfamiliar music uploads survive without tid or classifier keywords', () => {
	for (const title of [
		'【洛天依原创】权御天下',
		'【初音ミク】ラビットホール',
		'重音テト 新曲',
		'春日列车',
		'普通标题',
		'DECO*27 / 新曲',
		'Music Live at Tokyo 音乐会',
	])
		assert(mapBilibiliDynamicEntry(bilibili(title)), title)
	assert(mapBilibiliDynamicEntry(bilibili('十五分钟的组曲', '15:00')))

	for (const title of ['初音ミク Full Album', '洛天依 新专辑', 'アルバム 全曲'])
		assert(mapBilibiliDynamicEntry(bilibili(title, '1:00:00')), title)
})

void test('forwarded video keeps original playable track and forwarding author and timestamp', () => {
	const raw = bilibili('转发')
	delete raw.modules.module_dynamic.major
	raw.orig = bilibili('初音ミク 新曲')
	raw.orig.modules.module_author.mid = 99
	raw.orig.modules.module_author.pub_ts -= 3600
	const entry = mapBilibiliDynamicEntry(raw)
	assert.equal(entry.authorId, '42')
	assert.equal(entry.track.artistId, '99')
	assert.equal(entry.publishedAtMs, raw.modules.module_author.pub_ts * 1000)
})

void test('timeline merges descending across sources, deduplicates ids, preserves stable ties and leaves inputs untouched', () => {
	const b1 = mapBilibiliDynamicEntry(bilibili())
	const b2 = { ...b1, id: 'b2', publishedAtMs: now - 5 * HOUR }

	const y1 = {
		...b1,
		source: 'youtube',
		id: 'y1',
		publishedAtMs: now - 2 * HOUR,
	}

	const y2 = { ...y1, id: 'y2', publishedAtMs: b2.publishedAtMs }
	const b = [b2, b1]
	const y = [y1, y2, y1]
	assert.deepEqual(ids(mergeDynamicFeeds(b, y)), [b1.id, 'y1', 'b2', 'y2'])
	assert.equal(b[0], b2)
	assert.equal(y.length, 3)
	assert.equal(mergeDynamicFeeds([], []).length, 0)
})

void test('undated releases have stable recent weight and leave room for latest Bilibili posts', async () => {
	const releases = page(
		songs('release', 12).map((item) => ({
			...item,
			publishedAtEstimate: undefined,
			publishedTimeText: undefined,
		})),
	)

	const api = engine(new Map([[null, page()]]), releases)
	const first = await fetchPage(api.dependencies, options())
	const again = await fetchPage(api.dependencies, options())
	assert(
		first.items.every(
			(entry) =>
				entry.publishedAtMs <= now - 6 * HOUR &&
				entry.publishedAtMs >= now - 54 * HOUR,
		),
	)
	assert(new Set(first.items.map((entry) => entry.publishedAtMs)).size > 1)
	assert.deepEqual(
		Array.from(first.items, (entry) => entry.publishedAtMs),
		Array.from(again.items, (entry) => entry.publishedAtMs),
	)
	const bili = mapBilibiliDynamicEntry(bilibili())
	assert.equal(mergeDynamicFeeds([bili], first.items)[0].id, bili.id)
})

void test('following selector interleaves unique creators and handles exhausted sources', () => {
	const b = [1, 2, 3].map((id) => ({
		...creator,
		key: `bilibili::${id}`,
		source: 'bilibili',
	}))

	const y = [creator, { ...creator, key: 'youtube::other' }]
	assert.deepEqual(
		Array.from(interleaveFollowedCreators(b, y), (item) => item.key),
		[b[0].key, y[0].key, b[1].key, y[1].key, b[2].key],
	)
	assert.equal(interleaveFollowedCreators([...b, b[0]], []).length, 3)
	assert.equal(interleaveFollowedCreators([], y).length, 2)
})

void test('tabs activate exactly one platform and discard cross-source creator filters', () => {
	for (const bConnected of [false, true])
		for (const youtube of [false, true]) {
			for (const source of ['bilibili', 'youtube']) {
				const state = resolveDynamicSources(
					source,
					undefined,
					{ bilibili: bConnected, youtube },
					true,
				)

				assert.equal(state.bEnabled, source === 'bilibili' && bConnected)
				assert.equal(state.yEnabled, source === 'youtube' && youtube)
				assert.equal(
					state.requiresLogin,
					!{ bilibili: bConnected, youtube }[source],
				)
			}
		}

	const selected = resolveDynamicSources(
		'youtube',
		creator,
		{ bilibili: true, youtube: true },
		true,
	)

	assert.equal(selected.selectedCreator, creator)

	const switched = resolveDynamicSources(
		'bilibili',
		creator,
		{ bilibili: true, youtube: true },
		true,
	)

	assert.equal(switched.selectedCreator, undefined)
	assert.equal(switched.bEnabled, true)
	assert.equal(switched.yEnabled, false)

	const disconnected = resolveDynamicSources(
		'youtube',
		creator,
		{ bilibili: true, youtube: false },
		true,
	)

	assert.equal(disconnected.selectedCreator, undefined)
	assert.equal(disconnected.requiresLogin, true)

	const ios = resolveDynamicSources(
		'youtube',
		creator,
		{ bilibili: true, youtube: true },
		false,
	)

	assert.equal(ios.source, 'bilibili')
	assert.equal(ios.yEnabled, false)
	assert.equal(ios.bEnabled, true)
})

void test('cross-page cursor protection includes automatically consumed intermediate pages', async () => {
	const api = engine(
		new Map([
			[null, page([], 'p2')],
			['p2', page(songs('a', 10), 'p3')],
			['p3', page(songs('b', 10), 'p2')],
		]),
	)

	const first = await fetchPage(api.dependencies, options())
	assert.equal(getNextDynamicCursor(first, [first]), 'p3')
	const second = await fetchPage(api.dependencies, options({ cursor: 'p3' }))
	assert.equal(second.continuation, 'p2')
	assert.equal(getNextDynamicCursor(second, [first, second]), undefined)
})

void test('single-release collections use single action text and artist-only recommendations are excluded', async () => {
	const single = {
		kind: 'album',
		browseId: 'MPREsingle',
		title: '新曲',
		subtitle: 'Single • DECO*27',
		coverUrl: null,
	}

	const talk = { ...single, browseId: 'MPREtalk', title: '雑談 配信アーカイブ' }
	const api = engine(new Map([[null, page()]]), page([single, talk]))
	const result = await fetchPage(api.dependencies, options())
	assert.equal(result.items.length, 1)
	assert.equal(result.items[0].actionText, '发布了新单曲')
	assert.equal(result.items[0].mediaKind, 'song')

	const artistPage = page([song('unrelated')], null, [
		{ title: 'Related artists', items: [song('unrelated')] },
	])

	assert.equal(
		parseYouTubeArtistDynamicPage(artistPage, creator, true, now).length,
		0,
	)
})

void test('feed hook enables and refreshes only the selected source, including following queries', async () => {
	const { tsModuleLoader } = await import('../../../test/loadTsModule.mjs')

	for (const tab of ['bilibili', 'youtube']) {
		const requests = []
		const refreshes = []
		let personalEnabled
		let followingMid

		const query = (name) => ({
			data: { pages: [] },
			refetch: async () => {
				refreshes.push(name)
			},
			isSuccess: true,
		})

		const loadHook = tsModuleLoader({
			react: { useMemo: (fn) => fn() },
			'react-native': { Platform: { OS: 'android' } },
			'@tanstack/react-query': {
				useQueryClient: () => ({ invalidateQueries: async () => {} }),
			},
			'@/features/youtube/api': { youtubeCloudKey: ['youtube', 'cloud'] },
			'@/features/youtube/YouTubeAccountDialog': {
				useYouTubeAccount: () => ({
					data: { revision: 'account' },
					isPending: false,
				}),
			},
			'@/hooks/queries/bilibili/dynamic': {
				useBilibiliDynamicFeed: (_mid, enabled) => {
					requests.push(['bilibili', enabled])

					return query('bilibili')
				},
				useBilibiliFollowings: (mid) => {
					followingMid = mid

					return query('followings')
				},
			},
			'@/hooks/queries/bilibili/user': {
				usePersonalInformation: (enabled) => {
					personalEnabled = enabled

					return { ...query('personal'), data: { mid: 123 } }
				},
			},
			'@/hooks/stores/useAppStore': () => true,
			'@/hooks/utils/useTracedQuery': {
				useTracedQuery: (config) => {
					requests.push(['artists', config.enabled])

					return query('artists')
				},
				useTracedInfiniteQuery: (config) => {
					requests.push(['youtube', config.enabled])

					return query('youtube')
				},
			},
		})

		const { useVVUnifiedDynamicFeed } = loadHook('features/vv/dynamicFeed.ts')
		const feed = useVVUnifiedDynamicFeed(tab, undefined, true)
		assert.deepEqual(requests, [
			['bilibili', tab === 'bilibili'],
			['artists', tab === 'youtube'],
			['youtube', tab === 'youtube'],
		])
		assert.equal(personalEnabled, tab === 'bilibili')
		assert.equal(followingMid, tab === 'bilibili' ? 123 : undefined)
		await feed.refetch()
		assert.deepEqual(
			refreshes.sort((a, b) => a.localeCompare(b)),
			(tab === 'bilibili'
				? ['bilibili', 'personal', 'followings']
				: ['artists', 'youtube']
			).sort((a, b) => a.localeCompare(b)),
		)
	}
})

void test('cold feed and releases start before subscribed-artist pagination settles', async () => {
	const calls = []
	let resolveArtists

	const list = new Promise((resolve) => {
		resolveArtists = resolve
	})

	const pending = fetchPage(
		{
			subscribedArtists: () => {
				calls.push('artists')

				return list
			},
			browse: async (id) => {
				calls.push(id)

				return page(songs('feed', 10))
			},
			newReleases: async () => {
				calls.push('releases')

				return page([song('release')])
			},
		},
		options(),
	)

	await new Promise((resolve) => setImmediate(resolve))
	assert.deepEqual(calls, ['artists', 'FEsubscriptions', 'releases'])
	resolveArtists(artists())
	assert.equal((await pending).items.length, 11)
})

void test('cold feed failure and artist lookup failure are both observed without unhandled rejections', async () => {
	const lookupError = new Error('artist lookup failed')

	const failure = fetchPage(
		{
			subscribedArtists: async () => {
				throw lookupError
			},
			browse: async () => {
				throw new Error('feed failed')
			},
			newReleases: async () => page(),
		},
		options(),
	)

	await assert.rejects(failure, (error) => error === lookupError)
})

void test('cold feed shares the artist query in flight while starting independent requests', async () => {
	const { tsModuleLoader } = await import('../../../test/loadTsModule.mjs')
	const { QueryClient } = require('@tanstack/react-query')
	const client = new QueryClient()
	const calls = []
	let completeArtists

	const list = new Promise((resolve) => {
		completeArtists = resolve
	})

	let feedQuery

	const loadHook = tsModuleLoader({
		react: { useMemo: (fn) => fn() },
		'react-native': { Platform: { OS: 'android' } },
		'@tanstack/react-query': { useQueryClient: () => client },
		'@/features/youtube/api': {
			youtubeCloudKey: ['youtube', 'cloud'],
			getSubscribedArtistList: () => {
				calls.push('artists')

				return list
			},
			browseYouTubeMusic: async (id) => {
				calls.push(id)

				return page(songs('feed', 10))
			},
			getYouTubeNewReleases: async () => {
				calls.push('releases')

				return page()
			},
		},
		'@/features/youtube/YouTubeAccountDialog': {
			useYouTubeAccount: () => ({ data: { revision: 'account' } }),
		},
		'@/hooks/queries/bilibili/dynamic': {
			useBilibiliDynamicFeed: () => ({}),
			useBilibiliFollowings: () => ({}),
		},
		'@/hooks/queries/bilibili/user': {
			usePersonalInformation: () => ({}),
		},
		'@/hooks/stores/useAppStore': () => false,
		'@/hooks/utils/useTracedQuery': {
			useTracedQuery: (config) => {
				void client.fetchQuery(config)

				return { isSuccess: false, isPending: true }
			},
			useTracedInfiniteQuery: (config) => {
				feedQuery = config

				return { isPending: true }
			},
		},
	})

	const { useVVUnifiedDynamicFeed } = loadHook('features/vv/dynamicFeed.ts')
	useVVUnifiedDynamicFeed('youtube', undefined, true)
	assert.equal(feedQuery.enabled, true)

	const pending = feedQuery.queryFn({
		pageParam: null,
		signal: new AbortController().signal,
	})

	await new Promise((resolve) => setImmediate(resolve))
	assert.deepEqual(calls, ['artists', 'FEsubscriptions', 'releases'])
	completeArtists(artists())
	assert.equal((await pending).items.length, 10)
	client.clear()
})
