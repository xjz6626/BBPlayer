import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

import { tsModuleLoader, plain } from '../../../test/loadTsModule.mjs'

const { okAsync, errAsync, ResultAsync } = createRequire(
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
	primaryResult,
	onPrimaryFetch = () => {},
	onLog = () => {},
	beforeWrite = async () => {},
} = {}) {
	const calls = { primary: [], native: [], logs: [], writes: [], overlays: [] }
	const files = new Map()

	const provider = {
		searchBestMatchedLyrics: (keyword, duration) => {
			calls.primary.push([keyword, duration])
			onPrimaryFetch()

			if (primaryResult) {
				return ResultAsync.fromPromise(primaryResult, (error) => error)
			}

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
		constructor(...parts) {
			this.path = parts.join('/')
		}
		get exists() {
			return files.has(this.path)
		}
		parentDirectory = { create() {} }
		write(value) {
			files.set(this.path, value)
			calls.writes.push(JSON.parse(value))
		}
		async text() {
			return files.get(this.path)
		}
	}

	class Directory {
		get exists() {
			return files.size > 0
		}
		delete() {
			files.clear()
		}
		create() {}
	}

	const span = { setAttribute() {} }

	const service = tsModuleLoader({
		'@bbplayer/orpheus': { Orpheus: orpheus },
		'@bbplayer/splash': {},
		'@react-native-community/netinfo': {
			fetch: async () => ({ isConnected: true, isInternetReachable: true }),
		},
		'expo-file-system': { File, Directory, Paths: { document: 'document' } },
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
			traceSpan: async (_parent, options, run) => {
				if (options.op === 'file.write') await beforeWrite()

				return run()
			},
		},
		'@/utils/error-handling': { toastAndLogError() {} },
		'@/utils/log': {
			extend: () => ({
				info: (event) => {
					calls.logs.push(event)
					onLog(event)
				},
				debug() {},
				warning() {},
			}),
		},
		'@/utils/network': { isActuallyOffline: () => false },
	})('lib/services/lyricService.ts').default

	return { service, calls, files }
}

void test('all primary providers receive the cleaned bilingual keyword; native fallback is saved and pushes overlays', async () => {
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

void test('a primary match avoids native calls and remains unchanged', async () => {
	const { service, calls } = serviceWith({ primary: '[00:02.00]primary' })
	const result = await service.getBestMatchedLyricsWithFallback(track)
	assert.deepEqual(plain(result.value), { lrc: '[00:02.00]primary' })
	assert.equal(calls.native.length, 0)
})

void test('native lookup is Android YouTube only; missing/failed fallback preserves the primary error', async () => {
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

void test('Bilibili fallback remains the source-specific path', async () => {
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

void test('manual skip and edit supersede an automatic fetch already in flight', async (t) => {
	for (const action of ['skip', 'edit']) {
		await t.test(action, async () => {
			const request = Promise.withResolvers()
			const started = Promise.withResolvers()

			const { service, calls } = serviceWith({
				primaryResult: request.promise,
				onPrimaryFetch: started.resolve,
			})

			service.pushLyricsToOverlays = async (id) => calls.overlays.push(id)
			const pending = service.smartFetchLyrics(track)
			await started.promise

			const manual = await (action === 'skip'
				? service.skipLyric(track.uniqueKey)
				: service.saveLyricsToFile(
						{ id: track.uniqueKey, updateTime: 123, lrc: 'manual edit' },
						track.uniqueKey,
					))

			assert.equal(manual.isOk(), true)

			request.resolve({ lrc: 'stale automatic result' })
			const result = await pending
			assert.equal(result.isOk(), true)
			assert.deepEqual(plain(result.value), plain(manual.value))
			assert.deepEqual(plain(calls.writes), [plain(manual.value)])
			assert.deepEqual(calls.overlays, [track.uniqueKey])
		})
	}
})

void test('clearing lyrics invalidates in-flight fetches even when no cache directory exists', async () => {
	const request = Promise.withResolvers()
	const started = Promise.withResolvers()

	const { service, calls, files } = serviceWith({
		primaryResult: request.promise,
		onPrimaryFetch: started.resolve,
	})

	const pending = service.smartFetchLyrics(track)
	await started.promise
	assert.equal(service.clearAllLyrics().isOk(), true)

	request.resolve({ lrc: 'stale automatic result' })
	const result = await pending
	assert.equal(result.isOk(), true)
	assert.equal(result.value.lrc, undefined)
	assert.equal(calls.writes.length, 0)
	assert.equal(files.size, 0)

	const fresh = await service.smartFetchLyrics(track)
	assert.equal(fresh.isOk(), true)
	assert.equal(fresh.value.lrc, 'stale automatic result')
	assert.equal(calls.writes.length, 1)
})

void test('a queued automatic write is discarded when a manual skip arrives before it runs', async () => {
	const blocked = Promise.withResolvers()
	const writing = Promise.withResolvers()
	const fetched = Promise.withResolvers()

	const { service, calls } = serviceWith({
		primary: 'automatic result',
		beforeWrite: () => {
			writing.resolve()

			return blocked.promise
		},
		onLog: (event) => {
			if (event === 'lyrics.search.completed') fetched.resolve()
		},
	})

	const otherSong = service.saveLyricsToFile(
		{ id: 'other', updateTime: 1, lrc: 'other song' },
		'other',
	)

	await writing.promise
	const automatic = service.smartFetchLyrics(track)
	await fetched.promise
	const skipped = service.skipLyric(track.uniqueKey)
	blocked.resolve()

	const results = await Promise.all([otherSong, automatic, skipped])
	assert.equal(
		results.every((result) => result.isOk()),
		true,
	)
	assert.deepEqual(plain(results[1].value), plain(results[2].value))
	assert.deepEqual(
		calls.writes.map(({ id, lrc, manualSkip }) => ({ id, lrc, manualSkip })),
		[
			{ id: 'other', lrc: 'other song', manualSkip: false },
			{ id: track.uniqueKey, lrc: undefined, manualSkip: true },
		],
	)
})

void test('manual changes to another song leave an automatic fetch valid', async () => {
	const request = Promise.withResolvers()
	const started = Promise.withResolvers()

	const { service, calls } = serviceWith({
		primaryResult: request.promise,
		onPrimaryFetch: started.resolve,
	})

	const pending = service.smartFetchLyrics(track)
	await started.promise
	await service.skipLyric('other')
	request.resolve({ lrc: 'automatic result' })
	const result = await pending
	assert.equal(result.isOk(), true)
	assert.equal(result.value.lrc, 'automatic result')
	assert.equal(calls.writes.length, 2)
})
