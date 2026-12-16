import assert from 'node:assert/strict'
import test from 'node:test'

import { tsModuleLoader } from '../../../test/loadTsModule.mjs'

const tick = () => new Promise(setImmediate)

function setup({
	platform = 'android',
	tags = {
		title: '',
		keywords: ['初音ミク'],
		shortDescription: '',
		author: 'P主',
	},
} = {}) {
	const effects = []
	const listeners = new Set()
	const calls = []
	const storageKeys = []
	const snapshots = []
	const unsubscribes = []

	const load = tsModuleLoader({
		react: {
			useEffect: (fn) => effects.push(fn),
			useMemo: (fn) => fn(),
			useSyncExternalStore: (subscribe, snapshot) => {
				snapshots.push(snapshot)
				unsubscribes.push(subscribe(() => listeners.add(snapshot())))

				return snapshot()
			},
		},
		'react-native': { Platform: { OS: platform } },
		'@/features/youtube/api': {
			getYouTubeVideoTags: async (id) => {
				calls.push(id)

				return tags
			},
		},
		'@/utils/mmkv-instance': {
			mmkv: {
				getString: (key) => {
					storageKeys.push(key)

					return undefined
				},
				set: (key) => storageKeys.push(key),
			},
		},
	})

	return {
		...load('features/vv/youtubeTagEnrichment.ts'),
		calls,
		effects,
		listeners,
		storageKeys,
		snapshots,
		unsubscribes,
	}
}

const song = (n, extra = {}) => ({
	source: 'youtube',
	title: '新曲',
	artistName: 'P主',
	youtubeSong: {
		videoId: String(n).padStart(11, '0'),
		title: '新曲',
		artistName: 'P主',
	},
	badges: [],
	...extra,
})

void test('rows and list snapshots subscribe only to their own videos and remain stable across reads', async () => {
	const h = setup()
	h.useYouTubeTrackSingerTags('00000000001', '新曲', 'P主', false)
	const rowSnapshot = h.snapshots[0]
	h.useEnrichYouTubeTrackTags([song(2)])
	const listSnapshot = h.snapshots[1]
	assert.equal(rowSnapshot(), undefined)
	assert.equal(listSnapshot(), listSnapshot())
	const initial = listSnapshot()
	await h.youtubeTagCache.load('00000000003')
	assert.equal(h.listeners.size, 0)
	assert.equal(listSnapshot(), initial)
	await h.youtubeTagCache.load('00000000002')
	assert.equal(h.listeners.size, 1)
	assert.notEqual(listSnapshot(), initial)
	assert.equal(listSnapshot(), listSnapshot())
	assert.equal(rowSnapshot(), undefined)
	await h.youtubeTagCache.load('00000000001')
	assert.equal(h.listeners.size, 2)
	assert.equal(rowSnapshot(), h.youtubeTagCache.get('00000000001'))

	for (const unsubscribe of h.unsubscribes) unsubscribe()
})

void test('enrichment updates with the same input tracks and retains unrelated row identities', async () => {
	const h = setup()
	const tracks = [song(1), song(2)]
	await h.youtubeTagCache.load('00000000001')
	const first = h.useEnrichYouTubeTrackTags(tracks)
	assert.notEqual(first[0], tracks[0])
	assert.equal(first[1], tracks[1])
	await h.youtubeTagCache.load('00000000002')
	const next = h.useEnrichYouTubeTrackTags(tracks)
	assert.equal(next[0], first[0])
	assert.notEqual(next[1], first[1])
	assert.equal(next[1].scene, 'jp_vocaloid')
	assert.equal(h.useEnrichYouTubeTrackTags(tracks)[1], next[1])
})

void test('list enrichment never blocks initial render and limits silent metadata fetches to the first eight tracks', async () => {
	const h = setup()
	const tracks = Array.from({ length: 12 }, (_, n) => song(n))
	tracks[0].badges = ['中V', '关注']
	const first = h.useEnrichYouTubeTrackTags(tracks)
	assert.equal(first.length, 12)
	assert.equal(h.calls.length, 0)

	for (const effect of h.effects) effect()
	await tick()
	assert.equal(h.calls.length, 8)
	assert.deepEqual(
		h.calls,
		tracks.slice(0, 8).map((track) => track.youtubeSong.videoId),
	)
	assert(h.listeners.size > 0)
	const enriched = h.useEnrichYouTubeTrackTags(tracks)
	assert.equal(enriched[0].scene, 'jp_vocaloid')
	assert.deepEqual(Array.from(enriched[0].badges), ['关注', '日V'])
	assert.equal(enriched[0].youtubeSong.keywords[0], '初音ミク')
})

void test('list ignores Bilibili, already identified singers and cached songs; recycled row badges read cached tags', async () => {
	const h = setup()

	const tracks = [
		song(1, { source: 'bilibili' }),
		song(2, { title: '初音ミク新曲' }),
		song(3),
	]

	await h.youtubeTagCache.load(tracks[2].youtubeSong.videoId)
	h.useEnrichYouTubeTrackTags(tracks)

	for (const effect of h.effects) effect()
	await tick()
	assert.deepEqual(h.calls, ['00000000003'])
	const tags = h.useYouTubeTrackSingerTags('00000000003', '新曲', 'P主', false)
	assert.equal(tags[0].name, '初音未来')
	assert.equal(
		h.useYouTubeTrackSingerTags('00000000003', '初音ミク新曲', 'P主', false)
			.length,
		0,
	)
})

void test('player and detail fetch once on demand while false remains cache only', async () => {
	const h = setup()
	h.useYouTubeTrackSingerTags('00000000001', '新曲', 'P主', false)

	for (const effect of h.effects.splice(0)) effect()
	assert.equal(h.calls.length, 0)
	h.useYouTubeTrackSingerTags('00000000001', '新曲', 'P主')
	h.useYouTubeTrackSingerTags('00000000001', '新曲', 'P主')

	for (const effect of h.effects.splice(0)) effect()
	await tick()
	assert.equal(h.calls.length, 1)
	assert.equal(
		h.useYouTubeTrackSingerTags('00000000001', '新曲', 'P主')[0].name,
		'初音未来',
	)
})

void test('visible rows beyond the initial eight fetch after 150ms and update singer and scene badges', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] })

	const h = setup({
		tags: {
			title: '新曲 (feat. GUMI)',
			keywords: [],
			shortDescription: '',
			author: 'P主',
		},
	})

	const tracks = Array.from({ length: 12 }, (_, n) => song(n))
	const id = tracks[11].youtubeSong.videoId
	h.useYouTubeTrackSingerTags(id, '新曲', 'P主', 'visible')

	for (const effect of h.effects.splice(0)) effect()
	t.mock.timers.tick(149)
	assert.equal(h.calls.length, 0)
	t.mock.timers.tick(1)
	await tick()
	assert.deepEqual(h.calls, [id])
	assert.equal(
		h.useYouTubeTrackSingerTags(id, '新曲', 'P主', false)[0].name,
		'GUMI',
	)
	const enriched = h.useEnrichYouTubeTrackTags(tracks)[11]
	assert.equal(enriched.title, '新曲')
	assert.equal(enriched.youtubeSong.title, '新曲')
	assert.equal(enriched.youtubeSong.sourceTitle, '新曲 (feat. GUMI)')
	assert.equal(enriched.scene, 'jp_vocaloid')
	assert.deepEqual(Array.from(enriched.badges), ['日V'])
	assert(h.storageKeys.every((key) => key === 'vv.yt.singerTags.v2'))
})

void test('fast recycled rows cancel delayed loads and skip cached or keyword-rich metadata', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] })
	const h = setup()
	h.useYouTubeTrackSingerTags('00000000001', '新曲', 'P主', 'visible')
	const cleanup = h.effects.shift()()
	t.mock.timers.tick(100)
	cleanup()
	h.useYouTubeTrackSingerTags('00000000002', '新曲', 'P主', 'visible')

	for (const effect of h.effects.splice(0)) effect()
	t.mock.timers.tick(150)
	await tick()
	assert.deepEqual(h.calls, ['00000000002'])
	h.useYouTubeTrackSingerTags('00000000002', '新曲', 'P主', 'visible')
	h.useYouTubeTrackSingerTags('00000000003', '新曲', 'P主', 'visible', {
		title: '新曲',
		keywords: ['GUMI'],
	})
	h.useYouTubeTrackSingerTags('00000000004', '新曲', 'P主', false)

	for (const effect of h.effects.splice(0)) effect()
	t.mock.timers.tick(200)
	assert.deepEqual(h.calls, ['00000000002'])
})

void test('non-Android rows and players never request native metadata', (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] })
	const h = setup({ platform: 'ios' })

	for (const eager of [true, 'visible', false])
		h.useYouTubeTrackSingerTags('00000000001', '新曲', 'P主', eager)

	for (const effect of h.effects.splice(0)) effect()
	t.mock.timers.tick(200)
	assert.deepEqual(h.calls, [])
})

void test('localized trailing collaboration suffixes do not block list enrichment', async () => {
	const h = setup()
	const tracks = [song(1, { title: 'ハナタバ - Hanataba（合作音乐人：KAFU）' })]
	assert.equal(
		h.useYouTubeTrackSingerTags(
			'00000000001',
			tracks[0].title,
			'MIMI',
			false,
		)[0].name,
		'可不',
	)
	h.useEnrichYouTubeTrackTags(tracks)

	for (const effect of h.effects.splice(0)) effect()
	await tick()
	assert.deepEqual(h.calls, ['00000000001'])
})
