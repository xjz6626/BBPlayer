import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import { drizzle } from 'drizzle-orm/sqlite-proxy'

import { plain, tsModuleLoader } from '../../../test/loadTsModule.mjs'

const { normalizeRadioQueueLength, normalizeTrackRadioQueueLength } =
	tsModuleLoader()('constants/radioQueueLength.ts')

void test('radio queue length accepts presets and defaults missing or invalid values to 20', () => {
	for (const length of [10, 15, 20, 25, 30, 40, 50, 60]) {
		assert.equal(normalizeRadioQueueLength(length), length)
	}

	for (const value of [undefined, null, '30', 9, 51, 16, 20.5, NaN, Infinity]) {
		assert.equal(normalizeRadioQueueLength(value), 20)
	}
})

void test('track radio queue length accepts integers 1 through 10 and defaults invalid values to 5', () => {
	for (let length = 1; length <= 10; length++) {
		assert.equal(normalizeTrackRadioQueueLength(length), length)
	}

	for (const value of [0, 11, 2.5, undefined]) {
		assert.equal(normalizeTrackRadioQueueLength(value), 5)
	}
})

void test('settings hydration preserves saved queue lengths and defaults older or invalid values', () => {
	for (const [saved, trackSaved, expected, trackExpected] of [
		[undefined, undefined, 20, 5],
		[16, 11, 20, 5],
		[15, 11, 15, 5],
		[40, 4, 40, 4],
	]) {
		const load = tsModuleLoader({
			'@bbplayer/orpheus': {},
			expo: {},
			'@/components/modals/AlertModal': {},
			'@/lib/db/db': {},
			'@/utils/log': { __esModule: true, default: { extend: () => ({}) } },
			'@/utils/mmkv': {
				zustandStorage: {
					getItem: () =>
						JSON.stringify({
							state: {
								settings: {
									radioQueueLength: saved,
									trackRadioQueueLength: trackSaved,
								},
							},
							version: 6,
						}),
				},
			},
			'@/utils/startup-screen': {},
			'@/utils/toast': {},
		})

		const { useAppStore } = load('hooks/stores/useAppStore.ts')

		assert.equal(useAppStore.getState().settings.radioQueueLength, expected)
		assert.equal(
			useAppStore.getState().settings.trackRadioQueueLength,
			trackExpected,
		)
	}
})

const video = (id) => ({
	aid: id,
	bvid: `BV${id}`,
	cid: id,
	title: `Miku Bilibili ${id}`,
	owner: { mid: 1, name: 'Bilibili artist', face: '' },
	pubdate: 0,
	pic: '',
	duration: 180,
})

const song = (id, title = `YouTube song ${id}`) => ({
	videoId: `yt${String(id).padStart(9, '0')}`,
	title,
})

const youtubeKey = (id) => `youtube::${song(id).videoId}`

const renderSong = ({ videoId, title }) => ({
	playlistPanelVideoRenderer: {
		videoId,
		title: { simpleText: title },
		lengthText: { simpleText: '3:00' },
	},
})

const sample = (count, make, start = 1) =>
	Array.from({ length: count }, (_, index) => make(index + start))

function setup({
	length = 10,
	trackLength = 5,
	videos = [],
	pages = [],
	getRelatedVideos = async () => videos,
	getRadioPage = (_, index) => ({ items: pages[index], more: true }),
	addToQueue,
	bilibiliCookie = null,
	bilibiliApi = {},
	youtubeAccount = null,
	youtubeBrowse = () => ({}),
	history = {},
	seedRandom,
} = {}) {
	const queue = []
	const requests = []
	const youtubeRequests = []
	const historyRequests = []
	const stored = new Map()
	const candidates = []

	const dependencies = {
		'@bbplayer/orpheus': {
			Orpheus: {
				getQueueSize: async () => 0,
				getIsPlaying: async () => false,
				getYouTubeMusicAccountJson: async () => JSON.stringify(youtubeAccount),
				requestYouTubeMusicJson: async (endpoint, body) => {
					const payload = JSON.parse(body)
					youtubeRequests.push({ endpoint, ...payload })

					if (endpoint !== 'next')
						return JSON.stringify(youtubeBrowse(endpoint, payload))
					const { videoId, continuation } = payload
					const index = continuation === undefined ? 0 : Number(continuation)
					requests.push(index)
					const { items, more } = getRadioPage(videoId, index)

					const panel = {
						contents: items.map(renderSong),
						continuations: more
							? [
									{
										nextRadioContinuationData: {
											continuation: String(index + 1),
										},
									},
								]
							: [],
					}

					return JSON.stringify(
						index === 0
							? { contents: { playlistPanelRenderer: panel } }
							: { continuationContents: { playlistPanelContinuation: panel } },
					)
				},
			},
		},
		'react-native': { Platform: { OS: 'android' } },
		'@/features/vv/discover': { searchYouTubeTag: async () => ({ items: [] }) },
		'@/features/vv/tasteProfile': {
			getAllTimeRadioHistorySeeds: async (source) => {
				historyRequests.push(source)

				return history[source] ?? []
			},
			getLocalTasteProfile: async () => ({
				recentBilibiliSeeds: [],
				recentYouTubeSeeds: [],
				topArtistNames: new Set(),
				topTagIds: [],
			}),
		},
		'@/features/vv/trackPersistence': {
			persistUnifiedTracks: async (tracks) => tracks,
			unifyStoredTrack: (track) => track,
		},
		'@/hooks/stores/useAppStore': {
			__esModule: true,
			default: {
				getState: () => ({
					settings: {
						radioQueueLength: length,
						trackRadioQueueLength: trackLength,
					},
					bilibiliCookie,
					hasBilibiliCookie: () => !!bilibiliCookie,
				}),
			},
		},
		'@/lib/api/bilibili/api': {
			bilibiliApi: { getRelatedVideos, ...bilibiliApi },
		},
		'@/lib/services/bilibiliRecommendations': {
			getBilibiliMusicRecommendations: async () => [],
		},
		'@/lib/services/weeklyVocalRank': {
			getLatestWeeklyVocalRank: async () => ({ sections: [] }),
		},
		'@/utils/log': { __esModule: true, default: { warning: () => {} } },
		'@/utils/mmkv': {
			storage: {
				getString: (key) => stored.get(key),
				set: (key, value) => stored.set(key, value),
			},
		},
		'@/utils/neverthrow-utils': { returnOrThrowAsync: (result) => result },
		'@/utils/player': {
			addToQueue: addToQueue ?? (async (step) => queue.push(step)),
		},
	}

	const load = tsModuleLoader(dependencies)
	const selector = load('features/vv/radioSeedSelector.ts')

	if (seedRandom)
		dependencies['@/features/vv/radioSeedSelector'] = {
			...selector,
			pickWeightedSeeds: (pool, options) => {
				candidates.push(plain(pool.map((track) => track.uniqueKey)))

				return selector.pickWeightedSeeds(pool, {
					...options,
					random: seedRandom,
				})
			},
		}

	const { toUnifiedBilibiliTrack, toUnifiedYouTubeTrack } = load(
		'features/vv/types.ts',
	)

	const { mapBilibiliVideoDetailsToTrack } = load('utils/bilibili-track.ts')

	const makeBilibiliSeed = (id) =>
		toUnifiedBilibiliTrack(mapBilibiliVideoDetailsToTrack(video(id)))

	const makeYouTubeSeed = (id, title) => toUnifiedYouTubeTrack(song(id, title))

	return {
		...load('features/vv/radio.ts'),
		...selector,
		bilibiliSeed: makeBilibiliSeed(0),
		youtubeSeed: makeYouTubeSeed(0, 'Miku seed'),
		makeBilibiliSeed,
		makeYouTubeSeed,
		queue,
		requests,
		youtubeRequests,
		historyRequests,
		candidates,
		stored,
	}
}

void test('track radio caps Bilibili songs at its setting or explicit limit', async () => {
	const { startTrackRadio, bilibiliSeed, queue } = setup({
		length: 30,
		trackLength: 10,
		videos: sample(20, video, 0),
	})

	await startTrackRadio(bilibiliSeed)
	await startTrackRadio(bilibiliSeed, { limit: 3 })

	assert.deepEqual(
		queue.map(({ tracks }) => tracks.length),
		[10, 3],
	)
	assert.equal(queue[0].tracks[0].uniqueKey, 'bilibili::BV1')
})

void test('track radio follows YouTube continuations until its configured limit is reached', async () => {
	const { startTrackRadio, youtubeSeed, queue, requests } = setup({
		length: 30,
		trackLength: 10,
		pages: [
			[song(0), ...sample(15, song)],
			[song(15), song(100, 'Tutorial'), ...sample(10, song, 16)],
			sample(10, song, 26),
		],
	})

	await startTrackRadio(youtubeSeed)

	assert.deepEqual(requests, [0])
	assert.deepEqual(
		Array.from(queue[0].tracks, (track) => track.youtubeSong.videoId),
		sample(10, (id) => song(id).videoId),
	)
})

void test('track radio stops after three additional YouTube pages', async () => {
	const { startTrackRadio, youtubeSeed, queue, requests } = setup({
		length: 50,
		trackLength: 50,
		pages: sample(4, (id) => [song(id)]),
	})

	await startTrackRadio(youtubeSeed)

	assert.deepEqual(requests, [0, 1, 2, 3])
	assert.equal(queue[0].tracks.length, 4)
})

void test('track radio and VV mix read independent queue lengths', async () => {
	const { startTrackRadio, startVVMixRadio, bilibiliSeed, youtubeSeed, queue } =
		setup({
			length: 30,
			trackLength: 4,
			videos: sample(30, video),
			pages: [sample(30, song), sample(30, song, 31)],
		})

	await startTrackRadio(bilibiliSeed)
	await startVVMixRadio('jp_vocaloid', [bilibiliSeed, youtubeSeed])

	assert.deepEqual(
		queue.map(({ tracks }) => tracks.length),
		[4, 30],
	)
})

void test('VV mix interleaves sources, fills from the larger source and applies the final cap', async () => {
	const { startVVMixRadio, bilibiliSeed, youtubeSeed, queue, requests } = setup(
		{
			length: 40,
			videos: sample(3, video),
			pages: [
				[
					song(1, 'Miku YouTube 1'),
					song(2, 'Miku YouTube 2'),
					...sample(21, song, 3),
				],
				sample(22, song, 24),
			],
		},
	)

	const seeds = [bilibiliSeed, youtubeSeed]

	await startVVMixRadio('jp_vocaloid', seeds)
	await startVVMixRadio('jp_vocaloid', seeds, { limit: 2 })

	assert.deepEqual(requests, [0, 1, 0])
	assert.deepEqual(
		queue.map(({ tracks }) => tracks.length),
		[40, 2],
	)
	const sources = Array.from(queue[0].tracks, (track) => track.source)
	assert.deepEqual(sources.slice(0, 5), [
		'bilibili',
		'youtube',
		'bilibili',
		'youtube',
		'bilibili',
	])
	assert(sources.slice(5).every((source) => source === 'youtube'))
})

void test('VV mix keeps unclassified YouTube songs when Bilibili fills the scene', async () => {
	const { startVVMixRadio, bilibiliSeed, youtubeSeed, queue } = setup({
		videos: sample(10, (id) => ({ ...video(id), title: `洛天依 ${id}` })),
		getRadioPage: () => ({
			items: [song(1), song(2, 'Tutorial'), song(3, '洛天依新曲')],
		}),
	})

	for (const scene of ['cn_vocaloid', 'all']) {
		await startVVMixRadio(scene, [bilibiliSeed, youtubeSeed], { limit: 4 })
	}

	for (const { tracks } of queue) {
		assert.deepEqual(
			Array.from(tracks, (track) => track.source),
			['bilibili', 'youtube', 'bilibili', 'youtube'],
		)
		assert.equal(tracks[1].youtubeSong.videoId, song(3).videoId)
		assert.equal(tracks[3].scene, 'other')
	}
})

void test('VV retries empty and failed seeds for both sources and records the contributing seeds', async () => {
	const bilibiliRequests = []

	const radio = setup({
		seedRandom: () => 0,
		getRelatedVideos: async ({ bvid }) => {
			bilibiliRequests.push(bvid)

			if (bvid === 'BV1') throw new Error('related request failed')

			return bvid === 'BV2' ? [video(20)] : []
		},
		getRadioPage: (id) => {
			if (id === song(1).videoId) throw new Error('next request failed')

			return { items: id === song(2).videoId ? [song(20)] : [song(0)] }
		},
	})

	const seeds = [
		...sample(4, radio.makeBilibiliSeed, 0),
		...sample(4, radio.makeYouTubeSeed, 0),
	]

	await radio.startVVMixRadio('all', seeds)

	assert.deepEqual(bilibiliRequests, ['BV0', 'BV1', 'BV2'])
	assert.deepEqual(
		radio.youtubeRequests.map(({ videoId }) => videoId),
		sample(3, (id) => song(id).videoId, 0),
	)
	assert.deepEqual(
		Array.from(radio.queue[0].tracks, (track) => track.uniqueKey),
		['bilibili::BV20', `youtube::${song(20).videoId}`],
	)
	assert.deepEqual(
		Array.from(radio.getRecentRadioSeeds(), ({ key, source }) => [key, source]),
		[
			['bilibili::BV2', 'bilibili'],
			[`youtube::${song(2).videoId}`, 'youtube'],
		],
	)
})

void test('VV leaves seed history untouched when queue creation fails', async () => {
	const radio = setup({ videos: [video(1)], addToQueue: async () => false })

	await assert.rejects(
		radio.startVVMixRadio('all', [radio.bilibiliSeed]),
		/开启 VV 漫游失败/,
	)
	assert.equal(radio.stored.size, 0)
})

void test('weighted seeds apply all recency boundaries and sample distinct seeds', () => {
	const { pickWeightedSeeds, makeYouTubeSeed } = setup()
	const used = makeYouTubeSeed(1)
	const fresh = makeYouTubeSeed(2)
	const now = Date.UTC(2026, 10, 25)
	const hour = 60 * 60 * 1000

	for (const [hours, weight] of [
		[0, 0.05],
		[23, 0.05],
		[24, 0.15],
		[48, 0.4],
		[96, 0.7],
		[168, 1],
	]) {
		const probability = weight / (1 + weight)

		const options = {
			scene: 'cn_vocaloid',
			now,
			count: 1,
			recentSeeds: [
				{
					key: used.uniqueKey,
					source: used.source,
					usedAt: now - hours * hour,
				},
			],
		}

		assert.equal(
			pickWeightedSeeds([used, fresh], {
				...options,
				random: () => probability - 0.001,
			})[0],
			used,
		)
		assert.equal(
			pickWeightedSeeds([used, fresh], {
				...options,
				random: () => probability + 0.001,
			})[0],
			fresh,
		)
	}

	const options = {
		scene: 'cn_vocaloid',
		now,
		recentSeeds: [],
		random: () => 0.7,
	}

	const focused = makeYouTubeSeed(3, '洛天依新曲')
	assert.equal(
		pickWeightedSeeds([focused, fresh], { ...options, count: 1 })[0],
		fresh,
	)
	assert.deepEqual(
		Array.from(
			pickWeightedSeeds([used, used, fresh], { ...options, count: 3 }),
		),
		[fresh, used],
	)
})

void test('recent seed history keeps the newest 200 entries and prunes entries older than 30 days', () => {
	const {
		recordRecentRadioSeeds,
		getRecentRadioSeeds,
		makeYouTubeSeed,
		stored,
	} = setup()

	const now = Date.UTC(2026, 10, 25)
	const day = 24 * 60 * 60 * 1000
	const seeds = sample(200, makeYouTubeSeed)
	const newest = makeYouTubeSeed(201)
	recordRecentRadioSeeds([makeYouTubeSeed(0)], now - 31 * day)
	recordRecentRadioSeeds(seeds, now - day)
	recordRecentRadioSeeds([newest, seeds[0]], now)

	const entries = JSON.parse(stored.get('vv.radio.recentSeeds.v1'))
	assert.equal(entries.length, 200)
	assert.equal(entries[0].usedAt, now)
	assert.equal(entries[1].usedAt, now)
	assert.equal(
		entries.filter(({ key }) => key === seeds[0].uniqueKey).length,
		1,
	)
	assert(!entries.some(({ key }) => key === makeYouTubeSeed(0).uniqueKey))
	assert.equal(getRecentRadioSeeds(now + 30 * day).length, 2)
})

void test('all-time radio history filters by source and positive plays before limiting unique tracks', async (t) => {
	const sqlite = new DatabaseSync(':memory:')
	t.after(() => sqlite.close())
	sqlite.exec(`
		CREATE TABLE tracks (id INTEGER PRIMARY KEY, source TEXT);
		CREATE TABLE play_history (track_id INTEGER, start_time INTEGER, duration_played INTEGER);
		INSERT INTO tracks VALUES
			(1, 'youtube'), (2, 'youtube'), (3, 'youtube'), (4, 'bilibili'), (5, 'youtube');
		INSERT INTO play_history VALUES
			(1, 1000, 90), (1, 2000, 180), (2, 500, 1), (2, 3000, 0),
			(3, 4000, 0), (4, 5000, 90);
	`)

	const db = drizzle(async (sql, params) => ({
		rows: sqlite
			.prepare(sql)
			.all(...params)
			.map(Object.values),
	}))

	const load = tsModuleLoader({
		'@/hooks/utils/useTracedQuery': {},
		'@/lib/db/db': {
			__esModule: true,
			default: {
				select: db.select.bind(db),
				query: {
					tracks: {
						findMany: async () =>
							sqlite.prepare('SELECT * FROM tracks ORDER BY id DESC').all(),
					},
				},
			},
		},
		'@/lib/services/trackService': {
			trackService: { formatTrack: (track) => track },
		},
	})

	const { getAllTimeRadioHistorySeeds } = load('features/vv/tasteProfile.ts')

	assert.deepEqual(
		Array.from(await getAllTimeRadioHistorySeeds('youtube'), ({ id }) => id),
		[1, 2],
	)
	assert.deepEqual(
		Array.from(await getAllTimeRadioHistorySeeds('youtube', 1), ({ id }) => id),
		[1],
	)
	assert.deepEqual(
		Array.from(await getAllTimeRadioHistorySeeds('bilibili'), ({ id }) => id),
		[4],
	)
})

void test('VV samples six distinct Bilibili favorite folders in parallel and combines them with history', async () => {
	const folders = sample(9, (id) => ({ id, media_count: 20 * id + 1 }))
	const requests = []
	const pending = []
	const relatedRequests = []
	const history = { bilibili: [] }

	const radio = setup({
		bilibiliCookie: { SESSDATA: 'signed-in' },
		history,
		seedRandom: () => 0,
		bilibiliApi: {
			getUserInfo: async () => ({ mid: 42 }),
			getFavoritePlaylists: async ({ userMid }) => {
				assert.equal(userMid, 42)

				return [...folders, { id: 10, media_count: 0 }]
			},
			getFavoriteListContents: (request) => {
				requests.push(request)

				return new Promise((resolve) => pending.push(resolve))
			},
		},
		getRelatedVideos: async ({ bvid }) => {
			relatedRequests.push(bvid)

			return bvid === 'BV42' ? [video(43)] : []
		},
	})

	history.bilibili.push(radio.makeBilibiliSeed(41))

	const favorite = {
		...video(42),
		id: 42,
		upper: video(42).owner,
		cover: '',
		attr: 0,
		type: 2,
	}

	const mix = radio.startVVMixRadio('all', [radio.bilibiliSeed])
	await new Promise((resolve) => setImmediate(resolve))
	const parallelRequests = requests.length

	const page = {
		medias: [
			favorite,
			{ ...favorite, bvid: 'BV50', attr: 1 },
			{ ...favorite, bvid: 'BV51', type: 21 },
			{ ...favorite, bvid: 'BV52', title: 'Tutorial' },
		],
	}

	for (const resolve of pending) resolve(page)
	assert.equal(parallelRequests, 6)
	await mix

	assert.equal(new Set(requests.map(({ favoriteId }) => favoriteId)).size, 6)

	for (const { favoriteId, pn, pageSize } of requests) {
		assert.equal(pageSize, 20)
		assert(pn >= 1 && pn <= Math.ceil(folders[favoriteId - 1].media_count / 20))
	}

	assert.deepEqual(relatedRequests, ['BV0', 'BV41', 'BV42'])
	assert.deepEqual(
		[...new Set(radio.candidates[0])],
		['bilibili::BV0', 'bilibili::BV41', 'bilibili::BV42'],
	)
	assert.equal(radio.getRecentRadioSeeds()[0].key, 'bilibili::BV42')
})

void test('VV combines YouTube Liked Songs and two user playlists with history and fallback seeds', async () => {
	const history = { youtube: [] }
	const playlistIds = ['VLPLmine', 'VLPLother', 'VLPLthird']

	const radio = setup({
		history,
		youtubeAccount: { name: 'User' },
		seedRandom: () => 0,
		youtubeBrowse: (endpoint, { browseId }) => {
			if (endpoint === 'playlist/get_add_to_playlist')
				return {
					contents: playlistIds.map((id) => ({
						playlistAddToOptionRenderer: {
							playlistId: id.slice(2),
							title: { simpleText: id },
						},
					})),
				}

			const items =
				browseId === 'VLLM'
					? [song(1), song(2), song(5, 'Tutorial')]
					: [song(6 + playlistIds.indexOf(browseId))]

			return { contents: items.map(renderSong) }
		},
		getRadioPage: (id) => ({ items: id === song(2).videoId ? [song(20)] : [] }),
	})

	history.youtube.push(radio.makeYouTubeSeed(1))
	await radio.startVVMixRadio('all', [radio.youtubeSeed])

	assert.deepEqual(radio.historyRequests, ['bilibili', 'youtube'])

	const browseIds = radio.youtubeRequests
		.filter(({ endpoint }) => endpoint === 'browse')
		.map(({ browseId }) => browseId)

	const sampled = browseIds.slice(1)
	assert.equal(browseIds[0], 'VLLM')
	assert.equal(new Set(sampled).size, 2)
	assert(sampled.every((id) => playlistIds.includes(id)))
	assert.deepEqual(
		[...new Set(radio.candidates[1])],
		[
			youtubeKey(0),
			youtubeKey(1),
			youtubeKey(2),
			...sampled.map((id) => youtubeKey(6 + playlistIds.indexOf(id))),
		],
	)
	assert.deepEqual(
		radio.youtubeRequests
			.filter(({ endpoint }) => endpoint === 'next')
			.map(({ videoId }) => videoId),
		sample(3, (id) => song(id).videoId, 0),
	)
	assert.equal(radio.getRecentRadioSeeds()[0].key, youtubeKey(2))
})
