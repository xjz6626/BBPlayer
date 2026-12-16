import assert from 'node:assert/strict'
import test from 'node:test'

import {
	arrangeVVTracks,
	av2bv,
	bv2av,
	classifyVocalContent,
	cleanVocaloidLyricKeyword,
	composeRadioQueue,
	DEFAULT_RADIO_QUEUE_LENGTH,
	encWbi,
	extractBilibiliCollectionId,
	extractBilibiliFavoriteId,
	extractMissingSingerTags,
	extractYouTubeCommentsContinuation,
	extractYouTubeLyricsBrowseId,
	extractYouTubePlaylistBrowseId,
	extractYouTubePlaylistId,
	favoriteQueueTracks,
	favoriteYouTubeQueueTracks,
	getRadioQueueSteps,
	getWeeklyMainEntries,
	isEditableYouTubePlaylist,
	normalizeRadioQueueLength,
	parseAddToPlaylistOptions,
	parseExternalPlaylistInfo,
	parsePlaylistEditResult,
	parseWeeklyRankComment,
	parseYouTubeCommentsPage,
	parseYouTubePlainLyricsToLrc,
	parseYouTubeResponse,
	parseYouTubeSearchPage,
	parseYouTubeTimedLyricsToLrc,
	pickRadioSeeds,
	RADIO_QUEUE_LENGTH_OPTIONS,
	radioSeedRecencyWeight,
	recordRecentRadioSeeds,
	toUnifiedBilibiliTrack,
	toUnifiedYouTubeTrack,
	VV_DISCOVER_TAGS,
} from '@bbplayer/vv-core'

function song(videoId, title) {
	return {
		kind: 'song',
		videoId,
		title,
		artistName: 'Producer',
		artistUrl: '',
		coverUrl: null,
		duration: 180,
	}
}

function bilibili(bvid, title, cid = null) {
	return toUnifiedBilibiliTrack({
		uniqueKey:
			cid === null ? `bilibili::${bvid}` : `bilibili::${bvid}::${String(cid)}`,
		title,
		coverUrl: null,
		duration: 180,
		bilibiliMetadata: { bvid, cid },
	})
}

function playlist(browseId, title, owned = true) {
	return {
		kind: 'playlist',
		browseId,
		title,
		owned,
		coverUrl: null,
		subtitle: '',
	}
}

const PROFILE = { topArtistNames: new Set(), topTagIds: [] }
const DAY = 86_400_000

const lyric = (lyricLine, startTimeMilliseconds) => ({
	lyricLine,
	cueRange: { startTimeMilliseconds },
})

const lyricsShelf = (lyrics) => ({
	musicDescriptionShelfRenderer: {
		description: { runs: [{ text: lyrics }] },
	},
})

void test('converts known Bilibili IDs in both directions and round-trips large AV IDs', () => {
	for (const [av, bv] of [
		[170001, 'BV17x411w7KC'],
		[455017605, 'BV1Q541167Qg'],
	]) {
		assert.equal(av2bv(av), bv)
		assert.equal(bv2av(bv), av)
	}

	assert.equal(bv2av(av2bv(2251799813685247n)), 2251799813685247)
})

void test('extracts the first lyrics browse ID and formats timed lyrics to centiseconds', () => {
	assert.equal(
		extractYouTubeLyricsBrowseId({
			tabs: [
				{ browseId: 'VLLM' },
				{ endpoint: { browseId: 'MPLYt_first' } },
				{ browseId: 'MPLYt_second' },
			],
		}),
		'MPLYt_first',
	)
	assert.equal(extractYouTubeLyricsBrowseId({ browseId: 'MPRE_album' }), null)

	assert.equal(
		parseYouTubeTimedLyricsToLrc({
			shelves: [
				{ timedLyricsData: [lyric('♫', 0)] },
				{
					timedLyricsData: [
						lyric('  first  ', '1234'),
						lyric('♪', 60000),
						lyric('第二行', 123456),
						lyric(' ', 0),
						...[null, true, [], -1, ' ', '1e3'].map((time) =>
							lyric('bad', time),
						),
					],
				},
			],
		}),
		'[00:01.23]first\n[01:00.00]♪\n[02:03.45]第二行',
	)
	assert.equal(
		parseYouTubeTimedLyricsToLrc({ timedLyricsData: [lyric('♪', 0)] }),
		null,
	)
})

void test('plain YouTube lyrics preserve blank lines and omit note-only shelves', () => {
	assert.equal(
		parseYouTubePlainLyricsToLrc({
			shelves: [lyricsShelf('♫'), lyricsShelf('  First\r\n\r\n 第二行 ')],
		}),
		'First\n\n第二行',
	)
	assert.equal(parseYouTubePlainLyricsToLrc(lyricsShelf(' ♪\n♫ ')), null)
	assert.equal(parseYouTubePlainLyricsToLrc({ description: 'Unrelated' }), null)
})

const commentContinuation = (token) => ({
	continuationItemRenderer: {
		continuationEndpoint: { continuationCommand: { token } },
	},
})

void test('extracts WEB comments continuations within the comments section', () => {
	assert.equal(
		extractYouTubeCommentsContinuation({
			sections: [
				commentContinuation('recommendations'),
				{
					targetId: 'comments-section',
					contents: [
						{
							commentThreadRenderer: {
								replies: commentContinuation('replies'),
							},
						},
						commentContinuation('comments'),
					],
				},
			],
		}),
		'comments',
	)
	assert.equal(
		extractYouTubeCommentsContinuation({
			sectionIdentifier: 'comment-item-section',
			continuations: [{ reloadContinuationData: { continuation: 'reload' } }],
		}),
		'reload',
	)
	assert.equal(
		extractYouTubeCommentsContinuation(commentContinuation('other')),
		null,
	)
})

void test('parses entity and legacy comments in wire order with independent reply and page tokens', () => {
	const view = {
		commentViewModel: { commentViewModel: { commentKey: 'modern' } },
	}

	const modern = {
		commentThreadRenderer: {
			...view,
			replies: {
				commentRepliesRenderer: {
					contents: [view, commentContinuation('replies')],
				},
			},
		},
	}

	const legacy = {
		commentThreadRenderer: {
			comment: {
				commentRenderer: {
					commentId: 'old',
					authorText: { simpleText: 'Legacy' },
					contentText: { runs: [{ text: 'one ' }, { text: 'two' }] },
					replyCount: 0,
				},
			},
		},
	}

	const entity = {
		key: 'modern',
		properties: {
			commentId: 'new',
			content: { content: 'Text\n第二行' },
			publishedTime: '2 days ago',
		},
		author: {
			displayName: 'Creator',
			avatarThumbnailUrl: 'http://yt3.ggpht.com/avatar=s48-c-k',
			isCreator: true,
		},
		toolbar: { likeCountNotliked: '1.2K', replyCount: '2' },
	}

	const frameworkUpdates = {
		entityBatchUpdate: {
			mutations: [{ payload: { commentEntityPayload: entity } }],
		},
	}

	const response = {
		onResponseReceivedEndpoints: [
			{
				appendContinuationItemsAction: {
					continuationItems: [
						modern,
						legacy,
						modern,
						commentContinuation('next'),
					],
				},
			},
		],
		frameworkUpdates,
	}

	assert.deepEqual(parseYouTubeCommentsPage(response), {
		items: [
			{
				id: 'new',
				author: 'Creator',
				avatar: 'https://yt3.ggpht.com/avatar=s96-c-k',
				content: 'Text\n第二行',
				publishedTime: '2 days ago',
				likeCount: '1.2K',
				replyCount: '2',
				isOwner: true,
				repliesContinuation: 'replies',
			},
			{
				id: 'old',
				author: 'Legacy',
				avatar: null,
				content: 'one two',
				publishedTime: '',
				likeCount: '',
				replyCount: '0',
				isOwner: false,
				repliesContinuation: null,
			},
		],
		nextContinuation: 'next',
	})

	const standalone = parseYouTubeCommentsPage({
		contents: [view],
		frameworkUpdates,
	})

	assert.equal(standalone.items[0].id, 'new')
	assert.equal(standalone.items[0].repliesContinuation, null)
	assert.equal(standalone.nextContinuation, null)
	assert.deepEqual(parseYouTubeCommentsPage({ contents: [view] }), {
		items: [],
		nextContinuation: null,
	})
})

void test('extracts playlist IDs from provider URLs and rejects invalid hosts or IDs', () => {
	for (const [input, id, source] of [
		['https://music.163.com/playlist?id=123', '123', 'netease'],
		['分享 https://music.163.com/#/playlist?id=456&user=7。', '456', 'netease'],
		['y.qq.com/n/ryqq/playlist/789', '789', 'qq'],
		['https://i.y.qq.com/n2/m/share/details/taoge.html?id=321', '321', 'qq'],
		['https://c.y.qq.com/base/fcgi-bin/u?disstid=654', '654', 'qq'],
	])
		assert.deepEqual(parseExternalPlaylistInfo(input), { id, source })
	assert.equal(
		parseExternalPlaylistInfo('https://music.163.com.evil.test/?id=1'),
		null,
	)
	assert.equal(
		parseExternalPlaylistInfo('https://y.qq.com/?userid=1&id=2oops'),
		null,
	)
	assert.equal(
		parseExternalPlaylistInfo('https://evil.test/?url=music.163.com&id=1'),
		null,
	)

	const favorite = 'https://space.bilibili.com/123/favlist?fid=900'

	const collection =
		'https://www.bilibili.com/medialist/play/123?fid=901&ctype=21'

	assert.equal(extractBilibiliFavoriteId(favorite), '900')
	assert.equal(
		extractBilibiliFavoriteId(
			'https://www.bilibili.com/medialist/detail/ml900?fid=900&ctype=11',
		),
		'900',
	)
	assert.equal(extractBilibiliFavoriteId(collection), null)
	assert.equal(extractBilibiliFavoriteId('https://evil.test/?fid=900'), null)
	assert.equal(extractBilibiliCollectionId(collection), '901')
	assert.equal(
		extractBilibiliCollectionId('space.bilibili.com/123/lists/902'),
		'902',
	)
	assert.equal(
		extractBilibiliCollectionId('space.bilibili.com/123/lists/902?type=series'),
		null,
	)

	assert.equal(
		extractYouTubePlaylistId(
			'https://music.youtube.com/playlist?list=VLPL_123',
		),
		'PL_123',
	)
	assert.equal(
		extractYouTubePlaylistId(
			'https://www.youtube.com/watch?v=MTXs3LIAE24&list=PL_123',
		),
		'PL_123',
	)
	assert.equal(extractYouTubePlaylistId('PL_123'), 'PL_123')
	assert.equal(
		extractYouTubePlaylistBrowseId(
			'https://music.youtube.com/playlist?list=LM',
		),
		'VLLM',
	)
	assert.equal(
		extractYouTubePlaylistId(
			'https://youtube.com.evil.test/playlist?list=PL_123',
		),
		null,
	)
	assert.equal(
		extractYouTubePlaylistId('https://youtube.com/playlist?list=PL%2Finvalid'),
		null,
	)
	assert.equal(extractYouTubePlaylistId('VL'), null)
})

void test('classifies scenes, rejects noise, and fills missing singer tags', () => {
	assert.deepEqual(
		classifyVocalContent({ title: '【洛天依】普通歌', tid: 30 }),
		{
			scene: 'vocaloid_cn',
			score: 90,
			badges: ['中V'],
			isNoise: false,
		},
	)
	assert.equal(
		classifyVocalContent({ title: 'Hatsune Miku 本家' }).scene,
		'vocaloid_jp',
	)
	assert.equal(classifyVocalContent({ title: 'Anime OP' }).scene, 'anime')
	assert.equal(
		classifyVocalContent({ title: 'Miku livestream', mediaKind: 'live' }).score,
		0,
	)
	assert.deepEqual(
		extractMissingSingerTags({
			title: 'Song (feat. 重音テト)',
			artistName: 'Producer',
		}).map(({ name, scene }) => [name, scene]),
		[['重音テト', 'vocaloid_jp']],
	)
	assert.deepEqual(
		extractMissingSingerTags({
			title: 'Song / 洛天依',
			artistName: 'Producer',
		}),
		[],
	)
	assert.equal(VV_DISCOVER_TAGS.length, 12)
	assert.ok(
		VV_DISCOVER_TAGS.every((tag) => tag.bilibiliQuery && tag.youtubeQuery),
	)
	assert.equal(
		cleanVocaloidLyricKeyword(
			'DECO*27 - ゴーストルール - Ghost Rule (feat. Hatsune Miku)',
		),
		'ゴーストルール',
	)
})

void test('normalizes queue presets and applies seed decay at each boundary', () => {
	assert.deepEqual(RADIO_QUEUE_LENGTH_OPTIONS, [10, 20, 30, 40, 50])

	for (const length of [...RADIO_QUEUE_LENGTH_OPTIONS, 15, 25, 60])
		assert.equal(normalizeRadioQueueLength(length), length)

	for (const invalid of [undefined, null, '40', NaN, 16, 51])
		assert.equal(normalizeRadioQueueLength(invalid), DEFAULT_RADIO_QUEUE_LENGTH)

	const ages = [
		0,
		DAY - 1,
		DAY,
		2 * DAY - 1,
		2 * DAY,
		4 * DAY - 1,
		4 * DAY,
		7 * DAY - 1,
		7 * DAY,
		Infinity,
	]

	assert.deepEqual(
		ages.map(radioSeedRecencyWeight),
		[0.05, 0.05, 0.15, 0.15, 0.4, 0.4, 0.7, 0.7, 1, 1],
	)
})

void test('samples each source independently and identifies pages by BVID', () => {
	const recent = bilibili('BVRecent', '洛天依 recent', 1)
	const fresh = bilibili('BVFresh', '洛天依 fresh')
	const other = toUnifiedYouTubeTrack(song('YT000000001', 'Hatsune Miku'))
	const history = recordRecentRadioSeeds([recent], [], 10 * DAY)

	const result = pickRadioSeeds(
		[recent, bilibili('BVRecent', '洛天依 second page', 2), fresh, other],
		{
			scene: 'vocaloid_cn',
			recentSeeds: history,
			count: 3,
			now: 10 * DAY,
			random: () => 0.1,
		},
	)

	assert.deepEqual(result, { bilibili: [fresh, recent], youtube: [other] })
	assert.deepEqual(history, [
		{ source: 'bilibili', key: 'bilibili::BVRecent', usedAt: 10 * DAY },
	])
})

void test('composes an interleaved radio queue, deduplicates titles, and caps the length', () => {
	const songs = Array.from({ length: 12 }, (_, i) =>
		bilibili(`BVR${i}`, `洛天依 Song ${i}`),
	)

	const duplicate = toUnifiedYouTubeTrack(
		song('YT000000002', '[Official] 洛天依 Song 0'),
	)

	const second = toUnifiedYouTubeTrack(song('YT000000003', '独立的洛天依曲目'))

	const result = composeRadioQueue(
		songs,
		[duplicate, second],
		[],
		'vocaloid_cn',
		PROFILE,
		10,
	)

	assert.equal(result.length, 10)
	assert.deepEqual(result.slice(0, 3), [songs[0], songs[1], second])
	assert.deepEqual(
		composeRadioQueue([], [], [second, second], 'all', PROFILE),
		[second],
	)
	assert.deepEqual(
		getRadioQueueSteps([songs[0], second], false, true).map(
			({ tracks, playNext, playNow }) => [tracks[0], playNext, playNow],
		),
		[
			[second, true, false],
			[songs[0], true, false],
			[songs[0], false, true],
		],
	)
	assert.deepEqual(
		arrangeVVTracks([...songs, second], 'vocaloid_cn', 'youtube', PROFILE),
		[second],
	)
})

void test('favorites a mixed queue with private creation, anime precedence, dedupe, and one retry', async () => {
	const calls = []
	const events = []
	let attempts = 0
	let waits = 0

	const result = await favoriteQueueTracks(
		[
			bilibili('BVExisting', 'Existing'),
			bilibili('BVNew', 'First page', 1),
			bilibili('BVNew', 'Second page', 2),
			toUnifiedYouTubeTrack(song('YT000000001', '洛天依')),
			toUnifiedYouTubeTrack(song('YT000000002', 'Hatsune Miku')),
			toUnifiedYouTubeTrack(song('YT000000002', 'Hatsune Miku')),
			toUnifiedYouTubeTrack(song('YT000000003', 'Anime OST')),
			toUnifiedYouTubeTrack(song('YT000000004', 'Regular song')),
			toUnifiedYouTubeTrack(song('YT000000005', 'Denied song')),
		],
		{
			bilibili: {
				getFavoriteFolders: async () => [
					{ id: 5, title: 'Other', attr: 2 },
					{ id: 6, title: 'Default', attr: 1 },
				],
				getFavoriteFolderVideoIds: async (id) => {
					assert.equal(id, 6)

					return ['BVExisting']
				},
				addVideoToFavoriteFolder: async (id, folderId) => {
					calls.push(['bilibili', id, folderId])

					return { status: 'added' }
				},
			},
			youtube: {
				getEditableYouTubePlaylists: async () => [
					playlist('VLPLtypo', 'anmie'),
					playlist('VLPLanime', 'Anime'),
					playlist('VLPLreadonly', 'vocaloid', false),
				],
				createYouTubePlaylist: async (title, privacy) => {
					calls.push(['create', title, privacy])

					return playlist('VLPLvocaloid', title)
				},
				addSongToYouTubePlaylist: async ({ videoId }, target) => {
					calls.push(['playlist', videoId, target.browseId])
					assert.equal(target.containsSelectedVideos, undefined)

					if (videoId === 'YT000000001' && attempts++ === 0)
						throw new Error('HTTP 503')

					return { status: videoId === 'YT000000002' ? 'duplicate' : 'added' }
				},
				likeYouTubeSong: async (videoId, liked) => {
					calls.push(['like', videoId, liked])

					if (videoId === 'YT000000005')
						throw new Error('HTTP 403 permission denied')
				},
			},
		},
		{
			logger: (event) => events.push(event.type),
			waitBeforeRetry: async () => {
				waits++
			},
		},
	)

	assert.deepEqual(
		calls.filter(([source]) => source === 'bilibili'),
		[['bilibili', 'BVNew', 6]],
	)
	assert.deepEqual(
		calls.filter(([source]) => source !== 'bilibili'),
		[
			['create', 'vocaloid', 'PRIVATE'],
			['playlist', 'YT000000001', 'VLPLvocaloid'],
			['playlist', 'YT000000001', 'VLPLvocaloid'],
			['playlist', 'YT000000002', 'VLPLvocaloid'],
			['playlist', 'YT000000003', 'VLPLanime'],
			['like', 'YT000000004', true],
			['like', 'YT000000005', true],
		],
	)
	assert.equal(waits, 1)
	assert.deepEqual(events, ['youtube_favorite_failed'])
	assert.deepEqual(result, {
		bilibili: {
			folderTitle: 'Default',
			addedCount: 1,
			duplicateCount: 1,
			failedCount: 0,
			failureReasons: [],
		},
		youtube: {
			vocaloidAdded: 1,
			animeAdded: 1,
			likedAdded: 1,
			duplicateCount: 1,
			failedCount: 1,
			failureReasons: ['HTTP 403 permission denied'],
			createdPlaylists: ['vocaloid'],
		},
	})
})

void test('uses anmie as a fallback and refreshes playlists after an ambiguous create', async () => {
	const targets = []

	const anime = {
		...playlist('VLPLtypo', 'anmie'),
		containsSelectedVideos: 'ALL',
	}

	const vocaloid = playlist('VLPLvocaloid', 'vocaloid')
	let created = 0

	const result = await favoriteYouTubeQueueTracks(
		[song('YT000000001', 'Anime OP'), song('YT000000002', 'Miku')],
		{
			getEditableYouTubePlaylists: async () =>
				created ? [anime, vocaloid] : [anime],
			createYouTubePlaylist: async () => {
				created++
				throw new Error('Connection reset')
			},
			addSongToYouTubePlaylist: async (_song, target) => {
				assert.equal(target.containsSelectedVideos, undefined)
				targets.push(target.browseId)

				return { status: 'added' }
			},
			likeYouTubeSong: async () => assert.fail('Unexpected like'),
		},
	)

	assert.equal(created, 1)
	assert.deepEqual(targets, ['VLPLtypo', 'VLPLvocaloid'])
	assert.equal(result.failedCount, 0)
})

void test('parses weekly chart comments and extracts only resolved main ranks', () => {
	const sections = parseWeeklyRankComment({
		content: {
			message:
				'【OP/ED】\nED： BVEnding\nOP: BVOpening\n【往期回顾】\n1 BVHistory\n【主榜】\n2 BVDuplicate\n1 BVFirst\n3 BVFirst\n4 BVUnresolved',
			jump_url: { BVFirst: { title: ' First song ' } },
		},
	})

	assert.deepEqual(
		sections.map(({ title }) => title),
		['OP', '往期回顾', '主榜', 'ED'],
	)
	const main = sections[2].entries
	assert.equal(main[1].title, 'First song')

	for (const entry of main.slice(0, 3)) {
		entry.detail = {
			bvid: 'BVFirst',
			title: 'First song',
			pic: '//example.com/first.jpg',
			duration: 180,
			owner: { mid: 1, name: 'Producer', face: '//example.com/artist.jpg' },
			cid: 7,
		}
	}

	const result = getWeeklyMainEntries({
		sections,
		total: 7,
		video: {
			aid: 1,
			bvid: 'BVWeekly',
			title: 'Weekly list',
			cover: '',
			pubdate: 0,
		},
	})

	assert.deepEqual(
		result.map(({ rank, track }) => [rank, track.uniqueKey, track.scene]),
		[[1, 'bilibili::BVFirst', 'vocaloid_cn']],
	)
})

void test('parses InnerTube songs and writable playlist options', () => {
	const response = parseYouTubeResponse(
		JSON.stringify({
			contents: {
				videoRenderer: {
					videoId: 'YT000000001',
					title: { runs: [{ text: 'A song' }] },
					ownerText: { simpleText: 'An artist' },
					lengthText: { simpleText: '3:00' },
					publishedTimeText: { simpleText: '2 days ago' },
				},
			},
		}),
	)

	const {
		items: [parsed],
	} = parseYouTubeSearchPage(response, 10 * DAY)

	assert.deepEqual(
		[
			parsed.title,
			parsed.artistName,
			parsed.duration,
			parsed.publishedAtEstimate,
		],
		['A song', 'An artist', 180, 8 * DAY],
	)

	const options = parseAddToPlaylistOptions({
		contents: [
			{
				playlistAddToOptionRenderer: {
					playlistId: 'PLWritable',
					title: 'Anime',
					privacy: 'PRIVATE',
				},
			},
			{ playlistAddToOptionRenderer: { playlistId: 'LM', title: 'Liked' } },
			{
				playlistAddToOptionRenderer: {
					playlistId: 'PLOther',
					title: 'Read-only',
					isEditable: false,
				},
			},
		],
	})

	assert.deepEqual(
		options.map(({ browseId, privacyStatus }) => [browseId, privacyStatus]),
		[['VLPLWritable', 'PRIVATE']],
	)
	assert.ok(isEditableYouTubePlaylist(options[0]))
	assert.deepEqual(parsePlaylistEditResult({ status: 'STATUS_SUCCEEDED' }), {
		status: 'added',
	})
	assert.throws(
		() => parsePlaylistEditResult({ error: { code: 403 } }),
		/编辑权限/,
	)
})

void test('signs the WBI reference vector deterministically without mutating input', () => {
	const imgKey = '7cd084941338484aae1ad9425b84077c'
	const subKey = '4932caff0ff746eab6f01bf08b70ac45'
	const wts = 1702204169
	const query = { foo: '114', bar: '514', zab: 1919810 }
	const signed = encWbi(query, imgKey, subKey, wts)

	assert.deepEqual(query, { foo: '114', bar: '514', zab: 1919810 })
	assert.equal(
		signed,
		'bar=514&foo=114&wts=1702204169&zab=1919810&w_rid=8f6f2b5b3d485fe1886cec6a0be8c5d4',
	)
	assert.equal(
		encWbi(
			{ zab: 1919810, foo: "1!1'4", bar: '5(1)4*', wts: 0, w_rid: 'old' },
			imgKey,
			subKey,
			wts,
		),
		signed,
	)
})
