import assert from 'node:assert/strict'
import test from 'node:test'

import { tsModuleLoader, plain } from '../../../test/loadTsModule.mjs'

const load = tsModuleLoader()

const {
	extractYouTubeLyricsBrowseId: browseId,
	parseYouTubeTimedLyricsToLrc: timed,
	parseYouTubePlainLyricsToLrc: untimed,
} = load('features/youtube/youtubeLyrics.ts')

const { plainLyricsToLines } = load('utils/plainLyrics.ts')

const { parseAndMergeLyrics } = load(
	new URL(
		'../../../../../../packages/splash/src/parser/merge.ts',
		import.meta.url,
	),
)

const line = (lyricLine, time) => ({
	lyricLine,
	cueRange: { startTimeMilliseconds: time },
})

const shelf = (lyrics) => ({
	contents: {
		musicDescriptionShelfRenderer: {
			description: { runs: [{ text: lyrics }] },
		},
	},
})

test('lyrics browse ID recursively selects only MPLYt IDs, preserving wire order', () => {
	assert.equal(
		browseId({
			tabs: [
				{ browseId: 'VLLM' },
				{ endpoint: { browseId: 'MPLYt_one' } },
				{ browseId: 'MPLYt_two' },
			],
		}),
		'MPLYt_one',
	)

	for (const response of [
		{},
		{ browseId: null },
		{ browseId: 12 },
		{ browseId: 'MPRE_album' },
	])
		assert.equal(browseId(response), null)
})

test('timed lyrics skip blanks and invalid timestamps, preserve interludes and centiseconds', () => {
	const lrc = timed({
		contents: {
			lyrics: {
				timedLyricsData: [
					line('', '0'),
					line('  ', 12),
					line('First verse', '1234'),
					line('♪', 60000),
					line(' 次の行 ', 123456),
					line('bad', -1),
					line('bad', 'NaN'),
					line('bad', null),
					line('bad', undefined),
					line('bad', true),
					line('bad', []),
					line('bad', ' '),
				],
			},
		},
	})

	assert.equal(lrc, '[00:01.23]First verse\n[01:00.00]♪\n[02:03.45]次の行')
	assert.deepEqual(
		Array.from(parseAndMergeLyrics({ lrc }), (entry) => entry.content),
		['First verse', '♪', '次の行'],
	)

	for (const response of [
		{},
		{ timedLyricsData: [] },
		{ timedLyricsData: [line('♪', 0), line(' ', 1)] },
		{ timedLyricsData: [line('word', 'bad')] },
	])
		assert.equal(timed(response), null)
})

test('untimed lyrics remain independent plain verses for player scroll view and sharing selection', () => {
	const lrc = untimed(shelf('  First verse\r\n\r\n 第二行 \nThird verse  '))
	assert.equal(lrc, 'First verse\n\n第二行\nThird verse')
	assert.throws(() => parseAndMergeLyrics({ lrc }))
	assert.deepEqual(
		plain(plainLyricsToLines(lrc)).map((entry) => entry.content),
		['First verse', '第二行', 'Third verse'],
	)
	assert.equal(
		untimed({ description: { runs: [{ text: 'Not a lyrics shelf' }] } }),
		null,
	)
	assert.equal(untimed(shelf(' \n♪ ')), null)
	assert.equal(untimed(shelf(' ')), null)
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

const videoId = 'MTXs3LIAE24'

test('native lyrics use public Android next and browse, and timed lyrics avoid fallback request', async () => {
	const { api, calls } = apiWith((endpoint) =>
		endpoint === 'lyrics/next'
			? { tab: { browseId: 'MPLYt_test' } }
			: { timedLyricsData: [line('歌詞', 1000)] },
	)

	assert.equal(await api.getYouTubeMusicLyrics(videoId), '[00:01.00]歌詞')
	assert.deepEqual(calls, [
		{
			endpoint: 'lyrics/next',
			body: { videoId, isAudioOnly: true },
			subscriptions: false,
		},
		{
			endpoint: 'lyrics/browse',
			body: { browseId: 'MPLYt_test' },
			subscriptions: false,
		},
	])
})

test('native plain lyrics are preferred, missing Android plain text falls back to public WEB_REMIX', async () => {
	for (const nativePlain of [true, false]) {
		const { api, calls } = apiWith((endpoint) =>
			endpoint === 'lyrics/next'
				? { browseId: 'MPLYt_test' }
				: endpoint === 'browse' || nativePlain
					? shelf('Line one\nLine two')
					: {},
		)

		assert.equal(await api.getYouTubeMusicLyrics(videoId), 'Line one\nLine two')
		assert.deepEqual(
			calls.map((call) => call.endpoint),
			nativePlain
				? ['lyrics/next', 'lyrics/browse']
				: ['lyrics/next', 'lyrics/browse', 'browse'],
		)
		assert.equal(
			calls.every((call) => call.subscriptions === false),
			true,
		)
	}
})

test('missing lyrics IDs/content return null, request failures propagate to lyric service fallback', async () => {
	const empty = apiWith(() => ({}))
	assert.equal(await empty.api.getYouTubeMusicLyrics(videoId), null)
	assert.equal(empty.calls.length, 1)

	const failed = apiWith(() => {
		throw new Error('offline')
	})

	await assert.rejects(failed.api.getYouTubeMusicLyrics(videoId), /offline/)
})
