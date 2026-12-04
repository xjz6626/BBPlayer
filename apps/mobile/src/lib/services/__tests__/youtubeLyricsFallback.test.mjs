import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

import { tsModuleLoader, plain } from '../../../test/loadTsModule.mjs'

const { okAsync, errAsync } = createRequire(
	new URL('../../../../package.json', import.meta.url),
)('neverthrow')

const errors = tsModuleLoader()('lib/errors/index.ts')

const track = {
	uniqueKey: 'youtube::MTXs3LIAE24',
	source: 'youtube',
	title: "今はいいんだよ。 - It's okay now（合作音乐人：KAFU）",
	artist: { name: 'Artist' },
	duration: 200,
	youtubeMetadata: { videoId: 'MTXs3LIAE24' },
}

function serviceWith({
	os = 'android',
	primary = null,
	native = '[00:01.00]歌詞',
	nativeError = false,
} = {}) {
	const calls = { primary: [], native: [], logs: [], writes: [], overlays: [] }

	const provider = {
		searchBestMatchedLyrics: (keyword, duration) => {
			calls.primary.push([keyword, duration])

			return primary
				? okAsync({ lrc: primary })
				: errAsync(new Error('no match'))
		},
	}

	const orpheus = {
		isDesktopLyricsShown: false,
		isStatusBarLyricsEnabled: false,
		isCarLyricsEnabled: false,
	}

	class File {
		exists = false
		parentDirectory = { create() {} }
		write(value) {
			calls.writes.push(JSON.parse(value))
		}
	}

	const span = { setAttribute() {} }

	const service = tsModuleLoader({
		'@bbplayer/orpheus': { Orpheus: orpheus },
		'@bbplayer/splash': {},
		'@react-native-community/netinfo': {
			fetch: async () => ({ isConnected: true, isInternetReachable: true }),
		},
		'expo-file-system': { File, Paths: { document: 'document' } },
		'react-native': { Platform: { OS: os } },
		'@/features/youtube/api': {
			getYouTubeMusicLyrics: async (id) => {
				calls.native.push(id)

				if (nativeError) throw new Error('offline')

				return native
			},
		},
		'@/hooks/stores/useAppStore': {
			useAppStore: { getState: () => ({ settings: {} }) },
		},
		'@/lib/api/bilibili/api': { bilibiliApi: {} },
		'@/lib/api/kugou/api': { kugouApi: provider },
		'@/lib/api/netease/api': { neteaseApi: provider },
		'@/lib/api/qqmusic/api': { qqMusicApi: provider },
		'@/lib/errors': errors,
		'@/lib/services/trackService': { trackService: {} },
		'@/lib/tracing': {
			traceOperationResult: (_options, run) => run(span),
			traceSpan: (_parent, _options, run) => run(),
		},
		'@/utils/error-handling': { toastAndLogError() {} },
		'@/utils/log': {
			extend: () => ({
				info: (event) => calls.logs.push(event),
				debug() {},
				warning() {},
			}),
		},
		'@/utils/network': { isActuallyOffline: () => false },
	})('lib/services/lyricService.ts').default

	return { service, calls }
}

test('all primary providers receive the cleaned bilingual keyword; native fallback is saved and pushes overlays', async () => {
	const { service, calls } = serviceWith()
	service.pushLyricsToOverlays = async (id) => {
		calls.overlays.push(id)
	}

	const result = await service.smartFetchLyrics(track)
	assert.equal(result.isOk(), true)
	assert.equal(result.value.lrc, '[00:01.00]歌詞')
	assert.deepEqual(
		calls.primary,
		Array.from({ length: 3 }, () => ['今はいいんだよ。', 200000]),
	)
	assert.deepEqual(calls.native, ['MTXs3LIAE24'])
	assert.equal(calls.logs.includes('lyrics.youtube_native.fallback'), true)
	assert.equal(calls.writes.length, 1)
	assert.equal(calls.writes[0].id, track.uniqueKey)
	assert.equal(calls.writes[0].lrc, '[00:01.00]歌詞')
	assert.deepEqual(calls.overlays, [track.uniqueKey])
})

test('a primary match avoids native calls and remains unchanged', async () => {
	const { service, calls } = serviceWith({ primary: '[00:02.00]primary' })
	const result = await service.getBestMatchedLyricsWithFallback(track)
	assert.deepEqual(plain(result.value), { lrc: '[00:02.00]primary' })
	assert.equal(calls.native.length, 0)
})

test('native lookup is Android YouTube only; missing/failed fallback preserves the primary error', async () => {
	for (const options of [
		{ os: 'ios' },
		{ native: null },
		{ nativeError: true },
	]) {
		const { service, calls } = serviceWith(options)
		const result = await service.getBestMatchedLyricsWithFallback(track)
		assert.equal(result.isErr(), true)
		assert.match(result.error.message, /All lyric providers failed/)
		assert.equal(calls.native.length, options.os === 'ios' ? 0 : 1)
	}

	const { service, calls } = serviceWith()
	assert.equal(
		(
			await service.getBestMatchedLyricsWithFallback({
				...track,
				source: 'local',
			})
		).isErr(),
		true,
	)
	assert.equal(calls.native.length, 0)
})

test('Bilibili fallback remains the source-specific path', async () => {
	const { service, calls } = serviceWith()
	let requested
	service.getBilibiliSubtitleLyrics = (item) => {
		requested = item

		return okAsync({ lrc: '[00:03.00]Bilibili' })
	}

	const bilibili = {
		...track,
		source: 'bilibili',
		uniqueKey: 'bilibili::BVtest',
		bilibiliMetadata: { bvid: 'BVtest' },
	}

	assert.equal(
		(await service.getBestMatchedLyricsWithFallback(bilibili)).value.lrc,
		'[00:03.00]Bilibili',
	)
	assert.equal(requested, bilibili)
	assert.equal(calls.native.length, 0)
})
