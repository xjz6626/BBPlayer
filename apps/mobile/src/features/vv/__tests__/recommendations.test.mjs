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
		require: (name) =>
			name.startsWith('@/')
				? load(
						fileURLToPath(
							new URL(`../../../${name.slice(2)}.ts`, import.meta.url),
						),
					)
				: require(name),
	})
	modules.set(file, module.exports)

	return module.exports
}

const {
	arrangeVVTracks,
	scoreVVTrack,
	isBilibiliFeedCandidate,
	isBilibiliMusicVideo,
	matchTasteTags,
} = load(fileURLToPath(new URL('../recommendationLogic.ts', import.meta.url)))

const { toUnifiedBilibiliTrack, toUnifiedYouTubeTrack } = load(
	fileURLToPath(new URL('../types.ts', import.meta.url)),
)

const { unifiedPlaylistPayloads } = load(
	fileURLToPath(new URL('../playlistPayloads.ts', import.meta.url)),
)

const { mapBilibiliVideoDetailsToTrack } = load(
	fileURLToPath(new URL('../../../utils/bilibili-track.ts', import.meta.url)),
)

const profile = () => ({
	topArtistNames: new Set(),
	topTagIds: [],
	recentBilibiliSeeds: [],
	recentYouTubeSeeds: [],
})

function track(source, id, title, artistName = 'P主') {
	if (source === 'youtube')
		return toUnifiedYouTubeTrack({
			kind: 'song',
			videoId: id,
			title,
			artistName,
			artistUrl: 'https://youtube.com/channel/UCabc',
			coverUrl: null,
			duration: 180,
		})

	return toUnifiedBilibiliTrack({
		id: 1,
		source,
		uniqueKey: `bilibili::${id}`,
		title,
		artist: { name: artistName, remoteId: '42' },
		duration: 180,
		coverUrl: null,
		bilibiliMetadata: {
			bvid: id,
			isMultiPage: false,
			cid: null,
			videoIsValid: true,
		},
	})
}

const ids = (items) => Array.from(items, (item) => item.uniqueKey)

test('all scene interleaves both sources and preserves within-source ranking', () => {
	const items = [
		track('youtube', 'y1', '初音ミク 新曲一'),
		track('bilibili', 'b1', '洛天依 原创一'),
		track('youtube', 'y2', '动漫 OP 新曲二'),
		track('bilibili', 'b2', '星尘 原创二'),
	]

	assert.deepEqual(ids(arrangeVVTracks(items, 'all', 'all', profile())), [
		'bilibili::b1',
		'youtube::y1',
		'bilibili::b2',
		'youtube::y2',
	])
	assert.equal(items[0].source, 'youtube')
})

test('noise is never rescued by a favorite artist or cold-start fallback', () => {
	const taste = profile()
	taste.topArtistNames.add('初音ミク')

	const noise = [
		'初音ミク 雑談',
		'洛天依 教学',
		'Aimer reaction',
		'MV behind the scenes',
	]

	assert.equal(
		arrangeVVTracks(
			noise.map((title, i) => track('youtube', String(i), title, '初音ミク')),
			'jp_vocaloid',
			'all',
			taste,
		).length,
		0,
	)
	const short = track('youtube', 'short', '初音ミク 新曲')
	short.youtubeSong.mediaKind = 'short'
	assert.equal(arrangeVVTracks([short], 'all', 'all', taste).length, 0)
})

test('source filtering is strict during cold start', () => {
	const items = [
		track('bilibili', 'b', '洛天依'),
		track('youtube', 'y', '初音ミク'),
	]

	assert.deepEqual(
		ids(arrangeVVTracks(items, 'jp_vocaloid', 'bilibili', profile())),
		['bilibili::b'],
	)
	assert.deepEqual(
		ids(arrangeVVTracks(items, 'cn_vocaloid', 'youtube', profile())),
		['youtube::y'],
	)
})

test('six focused songs exclude all unrelated genres, including favorite artists', () => {
	for (const [scene, title] of [
		['cn_vocaloid', '洛天依'],
		['jp_vocaloid', '初音ミク'],
		['anime', '动漫 OP'],
	]) {
		const items = Array.from({ length: 7 }, (_, i) =>
			track(
				i % 2 ? 'bilibili' : 'youtube',
				`${scene}${i}`,
				`${title} 歌曲${i}`,
			),
		)

		items.unshift(track('youtube', 'generic', '普通流行曲', '最爱歌手'))
		const taste = profile()
		taste.topArtistNames.add('最爱歌手')
		const result = arrangeVVTracks(items, scene, 'all', taste)
		assert.equal(result.length, 7)
		assert(result.every((item) => item.scene === scene))
	}
})

test('cold start keeps focused songs first and fills to six clean songs', () => {
	const items = Array.from({ length: 9 }, (_, i) =>
		track(i % 2 ? 'youtube' : 'bilibili', String(i), `普通音乐${i}`),
	)

	items.push(track('youtube', 'target', '初音ミク 新歌'))
	const result = arrangeVVTracks(items, 'jp_vocaloid', 'all', profile())
	assert.equal(result.length, 6)
	assert.equal(result[0].uniqueKey, 'youtube::target')
	assert(result.some((item) => item.source === 'bilibili'))
})

test('artist, singer tags and followed creators contribute independently', () => {
	const item = track('youtube', 't', '初音ミク 新曲', 'DECO*27')
	const baseline = scoreVVTrack(item, 'all', profile())
	const taste = profile()
	taste.topArtistNames.add('deco*27')
	taste.topTagIds.push('miku')
	assert.equal(scoreVVTrack(item, 'all', taste), baseline + 60)
	item.badges.push('关注UP')
	assert.equal(scoreVVTrack(item, 'all', taste), baseline + 75)
	assert.equal(scoreVVTrack(item, 'jp_vocaloid', taste), baseline + 175)
})

test('taste changes order without mutating input scores or metadata', () => {
	const first = track('youtube', 'first', '初音ミク 原创甲', '甲')
	const preferred = track('youtube', 'second', '重音テト 原创乙', '乙')
	const taste = profile()
	taste.topArtistNames.add('乙')
	assert.deepEqual(
		ids(arrangeVVTracks([first, preferred], 'all', 'youtube', taste)),
		['youtube::second', 'youtube::first'],
	)
	assert.equal(first.score, 80)
	assert.equal(preferred.score, 80)
})

test('duplicates do not consume fallback slots and normalized titles deduplicate cross source', () => {
	const items = [
		track('bilibili', 'b', '【洛天依原创】曲名 (Official MV)'),
		track('youtube', 'y', '曲名'),
		track('youtube', 'y', '曲名'),
	]

	for (let i = 0; i < 6; i++)
		items.push(track('youtube', `fill${i}`, `流行曲${i}`))
	const result = arrangeVVTracks(items, 'cn_vocaloid', 'all', profile())
	assert.equal(result.length, 6)
	assert.equal(result[0].uniqueKey, 'bilibili::b')
	assert(!result.some((item) => item.uniqueKey === 'youtube::y'))
	assert.equal(new Set(ids(result)).size, 6)
})

test('Bilibili prescreen rejects redirects, missing ids, duration extremes and noisy titles', () => {
	const good = {
		goto: 'av',
		bvid: 'BV123',
		title: '洛天依 原创',
		duration: 180,
	}

	assert(isBilibiliFeedCandidate(good))

	for (const patch of [
		{ goto: 'ad' },
		{ bvid: '' },
		{ duration: undefined },
		{ duration: NaN },
		{ duration: 59 },
		{ duration: 721 },
		{ title: '初音ミク 教学' },
		{ title: '新曲 #shorts' },
	])
		assert(!isBilibiliFeedCandidate({ ...good, ...patch }))
	assert(isBilibiliFeedCandidate({ ...good, duration: 60 }))
	assert(isBilibiliFeedCandidate({ ...good, duration: 720 }))
})

test('Bilibili detail filtering handles both zone generations and noise takes priority', () => {
	const detail = {
		title: '无关键词的原创歌',
		owner: { name: '创作者' },
		duration: 200,
	}

	assert(isBilibiliMusicVideo({ ...detail, tid: 30 }))
	assert(isBilibiliMusicVideo({ ...detail, tid_v2: 2022 }))
	assert(isBilibiliMusicVideo({ ...detail, title: '初音ミク 新曲', tid: 1 }))
	assert(!isBilibiliMusicVideo({ ...detail, tid: 30, title: '洛天依 教学' }))
	assert(!isBilibiliMusicVideo({ ...detail, tid: 30, duration: 2000 }))
	assert(!isBilibiliMusicVideo({ ...detail, tid: 17 }))
})

test('singer taste tags resolve from song titles and artist names', () => {
	assert(matchTasteTags('洛天依 原创 星尘').includes('luotianyi'))
	assert(matchTasteTags('洛天依 原创 星尘').includes('stardust'))
	assert(matchTasteTags('初音ミク / 重音テト').includes('miku'))
	assert(matchTasteTags('初音ミク / 重音テト').includes('teto'))
	assert.equal(matchTasteTags('普通歌曲').length, 0)
})

test('mixed playlist payloads retain source-specific metadata', () => {
	const result = unifiedPlaylistPayloads([
		track('bilibili', 'BV123', '洛天依'),
		track('youtube', 'videoId', '初音ミク'),
	])

	assert.equal(result[0].track.source, 'bilibili')
	assert.equal(result[0].track.bilibiliMetadata.bvid, 'BV123')
	assert.equal(result[1].track.source, 'youtube')
	assert.equal(result[1].track.youtubeMetadata.videoId, 'videoId')
	assert.equal(result[1].artist.source, 'youtube')
	assert.equal(result[1].artist.remoteId, 'https://youtube.com/channel/UCabc')
})

test('region/ranking metadata without pages can become a playable Bilibili track', () => {
	const result = mapBilibiliVideoDetailsToTrack({
		aid: 1,
		bvid: 'BV1',
		cid: 23,
		title: '洛天依',
		pic: '//cover',
		owner: { mid: 42, name: 'P主', face: '//avatar' },
		duration: 180,
		pubdate: 1,
	})

	assert.equal(result.uniqueKey, 'bilibili::BV1')
	assert.equal(result.bilibiliMetadata.cid, 23)
	assert.equal(result.bilibiliMetadata.isMultiPage, false)
	assert.equal(result.coverUrl, 'https://cover')
})

const { getRadioQueueSteps } = load(
	fileURLToPath(new URL('../radioQueue.ts', import.meta.url)),
)

test('Radio inserts a full next-up block in order without replacing the current queue', () => {
	const items = [
		track('bilibili', 'a', '洛天依 A').bilibiliTrack,
		track('bilibili', 'b', '洛天依 B').bilibiliTrack,
		track('bilibili', 'c', '洛天依 C').bilibiliTrack,
	]

	const steps = getRadioQueueSteps(items, false, false)
	const queue = ['current', 'existing']

	for (const step of steps) {
		assert.equal(step.clearQueue, false)
		assert.equal(step.playNow, false)
		assert.equal(step.playNext, true)
		assert.equal(step.tracks.length, 1)
		queue.splice(1, 0, step.tracks[0].uniqueKey)
	}

	assert.deepEqual(queue, [
		'current',
		'bilibili::a',
		'bilibili::b',
		'bilibili::c',
		'existing',
	])
	assert.equal(items[0].uniqueKey, 'bilibili::a')
})

test('Radio starts the first related song for paused playback and keeps empty-queue order', () => {
	const items = [
		track('bilibili', 'a', '洛天依 A').bilibiliTrack,
		track('bilibili', 'b', '洛天依 B').bilibiliTrack,
	]

	const steps = getRadioQueueSteps(items, false, true)
	assert.equal(steps.at(-1).startFromKey, 'bilibili::a')
	assert.equal(steps.at(-1).playNext, false)
	assert.equal(steps.at(-1).playNow, true)
	const empty = getRadioQueueSteps(items, true, true)
	assert.equal(empty.length, 1)
	assert.equal(empty[0].playNext, false)
	assert.equal(empty[0].playNow, true)
	assert.deepEqual(ids(empty[0].tracks), ['bilibili::a', 'bilibili::b'])
	assert.equal(getRadioQueueSteps([], false, true).length, 0)
})

const { collectionDiscoverShelves, sortDiscoverYouTubeTracks } = load(
	fileURLToPath(new URL('../recommendationLogic.ts', import.meta.url)),
)

test('singer taste tags recognize Chinese, Japanese and romanized aliases', () => {
	for (const [content, tag] of [
		['初音未来', 'miku'],
		['Hatsune Miku', 'miku'],
		['KAFU', 'kafu'],
		['Luo Tianyi', 'luotianyi'],
		['星塵 Stardust', 'stardust'],
		['Kagamine Rin', 'kagamine'],
	])
		assert(matchTasteTags(content).includes(tag))
})

test('discover collection shelves retain grouping and navigation while removing duplicate song rows', () => {
	const song = { kind: 'song', videoId: 'v' }
	const album = { kind: 'album', browseId: 'MPRE1', title: '新专辑' }

	const shelves = [
		{
			title: '新发行',
			moreBrowseId: 'releases',
			moreParams: 'params',
			items: [song, album],
		},
		{ title: '歌曲', items: [song] },
	]

	const result = collectionDiscoverShelves(shelves)
	assert.equal(result.length, 1)
	assert.equal(result[0].title, '新发行')
	assert.equal(result[0].moreBrowseId, 'releases')
	assert.equal(result[0].moreParams, 'params')
	assert.equal(result[0].items[0], album)
	assert.equal(shelves[0].items.length, 2)
})

test('YouTube discover sorts available popularity and release metadata without mutating relevance order', () => {
	const items = [
		track('youtube', 'a', '初音ミク A'),
		track('youtube', 'b', '初音ミク B'),
		track('youtube', 'c', '初音ミク C'),
	]

	items[0].viewCountText = '12万次观看'
	items[1].viewCountText = '1.2M views'
	items[2].viewCountText = '900K views'
	items[0].youtubeSong.publishedAtEstimate = 100
	items[1].youtubeSong.publishedAtEstimate = 300
	items[2].youtubeSong.publishedAtEstimate = 200
	assert.deepEqual(ids(sortDiscoverYouTubeTracks(items, 'click')), [
		'youtube::b',
		'youtube::c',
		'youtube::a',
	])
	assert.deepEqual(ids(sortDiscoverYouTubeTracks(items, 'pubdate')), [
		'youtube::b',
		'youtube::c',
		'youtube::a',
	])
	assert.deepEqual(ids(sortDiscoverYouTubeTracks(items, 'totalrank')), [
		'youtube::a',
		'youtube::b',
		'youtube::c',
	])
})

const { needsSceneRecall } = load(
	fileURLToPath(new URL('../recommendationLogic.ts', import.meta.url)),
)

test('cold-start recall triggers for collection-only or duplicate-heavy homes until six focused songs exist', () => {
	assert(needsSceneRecall([], 'all'))

	const items = Array.from({ length: 6 }, (_, index) =>
		track('youtube', String(index), `初音ミク 新曲${index}`),
	)

	assert(!needsSceneRecall(items, 'jp_vocaloid'))
	assert(needsSceneRecall(items, 'anime'))
	assert(
		needsSceneRecall(
			[items[0], items[1], items[2], items[0], items[1], items[2]],
			'jp_vocaloid',
		),
	)
})

const { getWeeklyTracks, getWeeklyMainEntries } = load(
	fileURLToPath(new URL('../recommendationLogic.ts', import.meta.url)),
)

function weeklyEntry(rank, id, type = 'rank') {
	return {
		type,
		rank,
		bvid: id,
		detail: {
			aid: rank,
			bvid: id,
			cid: rank,
			title: id,
			duration: 180,
			pubdate: 1,
			pic: '',
			owner: { mid: 1, name: 'P主', face: '' },
		},
	}
}

const section = (title, ranks) => ({
	title,
	entries: ranks.map((rank) => weeklyEntry(rank, `${title}-${rank}`)),
})

test('weekly selection returns only the current main chart in real rank order', () => {
	const weekly = {
		sections: [
			section('OP', [1]),
			section('Super Hit', [1]),
			section('一年前', [1]),
			section('主榜', [3, 1, 2]),
			section('十年前', [1]),
			section('ED', [1]),
		],
	}

	assert.deepEqual(
		Array.from(getWeeklyTracks(weekly), (item) => item.title),
		['主榜-1', '主榜-2', '主榜-3'],
	)
	assert.deepEqual(
		Array.from(getWeeklyMainEntries(weekly), (entry) => entry.rank),
		[1, 2, 3],
	)
})

test('weekly selection prefers exact title, then named chart, then one eligible largest section', () => {
	const fallback = section('歌曲目录', [1, 2, 3, 4])
	assert.equal(
		getWeeklyTracks({ sections: [fallback, section(' 本期主榜 ', [1, 2])] })[0]
			.title,
		' 本期主榜 -1',
	)
	assert.equal(
		getWeeklyTracks({
			sections: [section('本期正榜', [1, 2]), section(' 主榜 ', [1, 2])],
		})[0].title,
		' 主榜 -1',
	)

	const excluded = [
		'历史主榜',
		'回顾',
		'一年前',
		'往期',
		'过去',
		'翻调',
		'副榜',
		'新曲',
		'pick',
		'Super Hit',
		'OP',
		'ED',
	]

	const weekly = {
		sections: [
			...excluded.map((title) => section(title, [1, 2, 3, 4, 5])),
			section('未知分区', [1]),
			section('目录', [1, 2]),
			fallback,
		],
	}

	assert.deepEqual(
		Array.from(getWeeklyTracks(weekly), (item) => item.title),
		[1, 2, 3, 4].map((rank) => `歌曲目录-${rank}`),
	)
	assert.equal(
		getWeeklyTracks({
			sections: [section('一年前', [1, 2]), section('未知', [1, 3])],
		}).length,
		0,
	)
	assert.equal(getWeeklyTracks().length, 0)
})

test('weekly ranks reject invalid/missing details and deduplicate ranks and videos without mutating input', () => {
	const entries = [
		weeklyEntry(3, 'third'),
		weeklyEntry(1, 'first'),
		weeklyEntry(2, 'second'),
		weeklyEntry(2, 'duplicate-rank'),
		weeklyEntry(4, 'first'),
		weeklyEntry(0, 'zero'),
		weeklyEntry(NaN, 'nan'),
		weeklyEntry(6, 'op', 'op'),
		{ rank: 7, type: 'rank' },
	]

	const before = [...entries]

	const selected = getWeeklyMainEntries({
		sections: [{ title: '主榜', entries }],
	})

	assert.deepEqual(
		Array.from(selected, ({ rank, track: item }) => [rank, item.title]),
		[
			[1, 'first'],
			[2, 'second'],
			[3, 'third'],
		],
	)
	assert.deepEqual(entries, before)
})
