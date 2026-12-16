import assert from 'node:assert/strict'
import test from 'node:test'

import { tsModuleLoader, plain } from '../../../test/loadTsModule.mjs'

const warnings = []

const load = tsModuleLoader({
	'@/utils/log': { warning: (...args) => warnings.push(args) },
})

const {
	favoriteYouTubeQueueTracks: favorite,
	findTargetYouTubePlaylist: find,
	resolveYouTubeFavoriteBucket: bucket,
} = load('features/vv/queueFavorite.ts')

const { classifyVocalContent } = load('features/vv/classifier.ts')

const song = (id, title = 'A regular song', artistName = '') => ({
	kind: 'song',
	videoId: `video${String(id).padStart(6, '0')}`,
	title,
	artistName,
	duration: 200,
})

const playlist = (title, overrides = {}) => ({
	kind: 'playlist',
	browseId: `VLPL${title.trim()}`,
	title,
	owned: true,
	...overrides,
})

function dependencies(overrides = {}) {
	const calls = {
		loads: [],
		lists: 0,
		membership: [],
		created: [],
		added: [],
		liked: [],
	}

	return {
		calls,
		deps: {
			delayMs: 0,
			youtubeTagCache: {
				load: async (id) => {
					calls.loads.push(id)

					return undefined
				},
			},
			getEditableYouTubePlaylists: async () => {
				calls.lists++

				return []
			},
			getYouTubePlaylistVideoIds: async (browseId) => {
				calls.membership.push(browseId)

				return new Set()
			},
			createYouTubePlaylist: async (options) => {
				calls.created.push(options)

				return playlist(options.title)
			},
			addSongToYouTubePlaylist: async (track, target) => {
				calls.added.push([track.videoId, target.title])

				return { status: 'added' }
			},
			likeYouTubeSong: async (videoId, liked) => {
				calls.liked.push([videoId, liked])
			},
			...overrides,
		},
	}
}

void test('scene buckets prioritize both Vocaloid languages and accept editable normalized anime/anmie titles only', () => {
	assert.deepEqual(
		['cn_vocaloid', 'jp_vocaloid', 'anime', 'other'].map(bucket),
		['vocaloid', 'vocaloid', 'anime', 'liked'],
	)

	const lists = [
		playlist('vocaloid', { owned: false }),
		playlist(' Vocaloid '),
		playlist('ANMIE'),
		playlist('anime', { kind: 'album' }),
	]

	assert.equal(find(lists, 'vocaloid'), lists[1])
	assert.equal(find(lists, 'anime'), lists[2])
	assert.equal(find(lists, 'liked'), undefined)
	assert.equal(find([playlist('anime', { owned: false })], 'anime'), undefined)
})

void test('all requested anime, utaite, CV and soundtrack cues classify as anime while singers retain precedence', () => {
	for (const cue of [
		'CV. Name',
		'声優',
		'声优',
		'キャラクターソング',
		'キャラソン',
		'soundtrack',
		'原声带',
		'Ado',
		'星街彗星',
		'星街すいせい',
		'Suisei',
		'花譜',
		'花谱',
		'Konomi Suzuki',
		'鈴木このみ',
		'ClariS',
		'EGOIST',
		'hololive',
		'ホロライブ',
	]) {
		assert.equal(
			classifyVocalContent({ title: `曲 ${cue}` }).scene,
			'anime',
			cue,
		)
		assert.equal(
			bucket(classifyVocalContent({ title: `洛天依 ${cue}` }).scene),
			'vocaloid',
			cue,
		)
		assert.equal(
			bucket(classifyVocalContent({ title: `初音ミク ${cue}` }).scene),
			'vocaloid',
			cue,
		)
	}

	assert.equal(classifyVocalContent({ title: 'Shadow song' }).scene, 'other')
})

void test('deduplicates IDs, enriches metadata before classifying and creates each missing private playlist exactly once', async () => {
	const tracks = [
		song(1),
		song(2),
		song(3, 'OST'),
		song(4, 'Anime OP'),
		song(5),
	]

	const { deps, calls } = dependencies()
	deps.youtubeTagCache.load = async (id) => {
		calls.loads.push(id)

		return id === tracks[0].videoId
			? { title: '可不', keywords: [], shortDescription: '', author: '' }
			: id === tracks[1].videoId
				? { title: '', keywords: ['洛天依'], shortDescription: '', author: '' }
				: undefined
	}

	const result = plain(await favorite([...tracks, tracks[0]], deps))
	assert.deepEqual(result, {
		vocaloidAdded: 2,
		animeAdded: 2,
		likedAdded: 1,
		duplicateCount: 0,
		failedCount: 0,
		failureReasons: [],
		createdPlaylists: ['vocaloid', 'anime'],
	})
	assert.equal(calls.lists, 1)
	assert.deepEqual(calls.membership, ['VLLM'])
	assert.equal(calls.loads.length, 5)
	assert.deepEqual(plain(calls.created), [
		{ title: 'vocaloid', privacyStatus: 'PRIVATE' },
		{ title: 'anime', privacyStatus: 'PRIVATE' },
	])
	assert.deepEqual(calls.liked, [[tracks[4].videoId, true]])
})

void test('only writes songs missing from their target and counts saved songs as duplicates', async () => {
	const vocaloid = playlist('vocaloid')
	const anime = playlist('anime')

	const tracks = [
		song(1),
		song(2, 'Miku'),
		song(3, 'Anime'),
		song(4),
		song(5, 'KAFU'),
		song(6, 'Anime OP'),
	]

	const { deps, calls } = dependencies({
		getEditableYouTubePlaylists: async () => [vocaloid, anime],
	})

	const saved = new Map([
		['VLLM', [tracks[0].videoId, tracks[4].videoId]],
		[vocaloid.browseId, [tracks[1].videoId, tracks[5].videoId]],
		[anime.browseId, [tracks[2].videoId, tracks[3].videoId]],
	])

	deps.getYouTubePlaylistVideoIds = async (browseId) => {
		calls.membership.push(browseId)

		return new Set(saved.get(browseId))
	}

	assert.deepEqual(plain(await favorite(tracks, deps)), {
		vocaloidAdded: 1,
		animeAdded: 1,
		likedAdded: 1,
		duplicateCount: 3,
		failedCount: 0,
		failureReasons: [],
		createdPlaylists: [],
	})
	assert.deepEqual(calls.membership, [
		'VLLM',
		vocaloid.browseId,
		anime.browseId,
	])
	assert.deepEqual(calls.liked, [[tracks[3].videoId, true]])
	assert.deepEqual(calls.added, [
		[tracks[4].videoId, 'vocaloid'],
		[tracks[5].videoId, 'anime'],
	])
})

void test('membership failures prevent writes to the affected target', async () => {
	const liked = song(1)

	const { deps, calls } = dependencies({
		getYouTubePlaylistVideoIds: async () => {
			throw new Error('membership unavailable')
		},
		getEditableYouTubePlaylists: async () => [playlist('vocaloid')],
	})

	const result = await favorite(
		[liked, song(2, 'Miku'), song(3, 'Anime')],
		deps,
	)

	assert.equal(result.failedCount, 2)
	assert.equal(result.animeAdded, 1)
	assert.deepEqual(calls.liked, [])
	assert.deepEqual(calls.added, [[song(3).videoId, 'anime']])
})

void test('existing playlists are reused and picker membership never incorrectly marks other songs as duplicates', async () => {
	const { deps, calls } = dependencies({
		getEditableYouTubePlaylists: async () => [
			playlist(' VOCALOID ', { containsSelectedVideos: 'ALL' }),
			playlist('anmie'),
		],
	})

	deps.addSongToYouTubePlaylist = async (track, target) => {
		assert.equal(target.containsSelectedVideos, undefined)
		calls.added.push([track.videoId, target.title])

		return { status: track.videoId === song(2).videoId ? 'duplicate' : 'added' }
	}

	const result = await favorite(
		[song(1, 'GUMI'), song(2, '重音テト'), song(3, 'Anime')],
		deps,
	)

	assert.equal(result.vocaloidAdded, 1)
	assert.equal(result.animeAdded, 1)
	assert.equal(result.duplicateCount, 1)
	assert.equal(calls.created.length, 0)
})

void test('liked-only queues do not fetch playlists, tag failures use title and individual mutation failures do not abort', async () => {
	const { deps, calls } = dependencies({
		youtubeTagCache: {
			load: async () => {
				throw new Error('tag unavailable')
			},
		},
	})

	deps.likeYouTubeSong = async (id) => {
		calls.liked.push(id)

		if (id === song(1).videoId) throw new Error('failed')
	}

	const result = await favorite([song(1), song(2)], deps)
	assert.equal(result.likedAdded, 1)
	assert.equal(result.failedCount, 1)
	assert.equal(calls.lists, 0)
})

void test('failed playlist lookup or creation is retried for subsequent tracks', async () => {
	for (const listFailure of [true, false]) {
		let lists = 0
		let creates = 0

		const { deps } = dependencies({
			getEditableYouTubePlaylists: async () => {
				lists++

				if (listFailure && lists === 1) throw new Error('offline')

				return []
			},
			createYouTubePlaylist: async ({ title }) => {
				creates++

				if (!listFailure && creates === 1) throw new Error('forbidden')

				return playlist(title)
			},
		})

		const result = await favorite(
			[song(1, 'Miku'), song(2, 'KAFU'), song(3)],
			deps,
		)

		assert.equal(result.failedCount, 1)
		assert.equal(result.vocaloidAdded, 1)
		assert.equal(result.likedAdded, 1)
		assert.deepEqual(plain(result.failureReasons), [
			listFailure ? 'offline' : 'forbidden',
		])
		assert.equal(lists, listFailure ? 2 : 1)
		assert.equal(creates, listFailure ? 1 : 2)
	}
})

void test('logs each failed track and keeps the first three distinct failure reasons', async () => {
	const firstWarning = warnings.length
	const tracks = [song(1), song(2), song(3), song(4), song(5)]

	const errors = [
		new Error('请先登录 YouTube Music'),
		new Error('请先登录 YouTube Music'),
		new Error('missing permission'),
		new Error('invalid video ID'),
		new Error('validation error'),
	]

	let writes = 0

	const { deps } = dependencies({
		likeYouTubeSong: async () => {
			throw errors[writes++]
		},
	})

	const result = await favorite(tracks, deps)
	assert.equal(writes, tracks.length)
	assert.equal(result.failedCount, tracks.length)
	assert.deepEqual(plain(result.failureReasons), [
		errors[0].message,
		errors[2].message,
		errors[3].message,
	])
	assert.deepEqual(
		warnings
			.slice(firstWarning)
			.map(([event, attributes, error]) => [
				event,
				attributes['youtube.video_id'],
				attributes['vv.bucket'],
				error,
			]),
		tracks.map((track, index) => [
			'vv.queue.favorite_failed',
			track.videoId,
			'liked',
			errors[index],
		]),
	)
})

void test('retries a transient like or playlist write once', async () => {
	let likes = 0
	let adds = 0

	const { deps } = dependencies({
		likeYouTubeSong: async () => {
			if (++likes === 1) throw new Error('Network request failed')
		},
		addSongToYouTubePlaylist: async () => {
			if (++adds === 1) throw new Error('YouTube Music 请求失败（429）')

			if (adds > 2) throw new Error('YouTube Music 请求失败（503）')

			return { status: 'added' }
		},
	})

	const result = await favorite(
		[song(1), song(2, 'Miku'), song(3, 'KAFU')],
		deps,
	)

	assert.equal(likes, 2)
	assert.equal(adds, 4)
	assert.equal(result.likedAdded, 1)
	assert.equal(result.vocaloidAdded, 1)
	assert.equal(result.failedCount, 1)
	assert.deepEqual(plain(result.failureReasons), [
		'YouTube Music 请求失败（503）',
	])
})

void test('checks VLLM again before retrying a like with an unconfirmed response', async () => {
	const track = song(1)
	let likes = 0

	const { deps } = dependencies({
		getYouTubePlaylistVideoIds: async () =>
			new Set(likes ? [track.videoId] : []),
		likeYouTubeSong: async () => {
			likes++
			throw new Error('Network request failed')
		},
	})

	const result = await favorite([track], deps)
	assert.equal(likes, 1)
	assert.equal(result.duplicateCount, 1)
	assert.equal(result.likedAdded, 0)
	assert.equal(result.failedCount, 0)
})

void test('empty input and invalid IDs cannot perform mutations', async () => {
	const { deps, calls } = dependencies()
	assert.equal((await favorite([], deps)).failedCount, 0)
	assert.equal(
		(await favorite([{ ...song(1), videoId: 'invalid' }], deps)).failedCount,
		1,
	)
	assert.equal(calls.loads.length, 0)
	assert.equal(calls.lists, 0)
})
