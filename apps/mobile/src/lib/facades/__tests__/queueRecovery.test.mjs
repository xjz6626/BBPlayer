import assert from 'node:assert/strict'
import { createRequire } from 'node:module'
import test from 'node:test'

import { tsModuleLoader, plain } from '../../../test/loadTsModule.mjs'

const { ok } = createRequire(
	new URL('../../../../package.json', import.meta.url),
)('neverthrow')

const logger = { info() {}, warning() {}, debug() {} }

const { PlaylistFacade, queueTrackToPayload } = tsModuleLoader({
	'@/lib/api/bbplayer/client': { api: {} },
	'@/lib/db/db': { default: {} },
	'@/lib/db/schema': {},
	'@/lib/services/artistService': { artistService: {} },
	'@/lib/services/playlistService': { playlistService: {} },
	'@/lib/services/trackService': { trackService: {} },
	'@/lib/workers/PlaylistSyncWorker': { playlistSyncWorker: {} },
	'@/utils/log': { extend: () => logger },
	'@/lib/errors/facade': {
		createFacadeError: (_name, message, options) => new Error(message, options),
	},
	'@/lib/errors/service': {
		createValidationError: (message) => new Error(message),
	},
})('lib/facades/playlist.ts')

const track = (id, extra = {}) => ({
	id,
	title: ' Song ',
	url: 'orpheus://track',
	duration: 123.6,
	artwork: 'https://cover',
	...extra,
})

test('mixed queue recovers both sources outside SQLite in order, preserving existing tracks and skipping invalid IDs', async () => {
	const recovered = []
	let savedIds

	const trackService = {
		withDB() {
			return this
		},
		findTrackIdsByUniqueKeys: async () =>
			ok(new Map([['local::existing', 10]])),
		findOrCreateTrack: async (payload) => {
			recovered.push(plain(payload))

			return ok({
				id: 10 + recovered.length,
				uniqueKey:
					payload.source === 'youtube'
						? `youtube::${payload.youtubeMetadata.videoId}`
						: `bilibili::${payload.bilibiliMetadata.bvid}`,
			})
		},
	}

	const playlistService = {
		withDB() {
			return this
		},
		createPlaylist: async () => ok({ id: 7 }),
		addManyTracksToLocalPlaylist: async (_id, ids) => {
			savedIds = ids

			return ok(ids)
		},
	}

	const facade = new PlaylistFacade(
		trackService,
		playlistService,
		{},
		{ transaction: (run) => run({}) },
		{},
	)

	const result = await facade.saveQueueAsPlaylist('Mixed', [
		track('local::existing'),
		track('bilibili::BV123'),
		track('youtube::MTXs3LIAE24'),
		track('youtube::bad'),
		track('youtube::MTXs3LIAE24'),
	])

	assert.equal(result.isOk(), true)
	assert.deepEqual(plain(result.value), {
		playlistId: 7,
		savedCount: 3,
		recoveredCount: 2,
		skippedCount: 1,
		skippedKeys: ['youtube::bad'],
	})
	assert.deepEqual(Array.from(savedIds), [10, 11, 12])
	assert.deepEqual(
		recovered.map((payload) => payload.source),
		['bilibili', 'youtube'],
	)
	assert.deepEqual(recovered[1], {
		title: 'Song',
		source: 'youtube',
		artistId: null,
		coverUrl: 'https://cover',
		duration: 124,
		youtubeMetadata: { videoId: 'MTXs3LIAE24' },
	})
})

test('YouTube queue recovery validates exact ID, defaults metadata and clamps duration; Bilibili multipage behavior remains', () => {
	assert.deepEqual(
		plain(
			queueTrackToPayload(
				track('youtube::MTXs3LIAE24', {
					title: ' ',
					artwork: undefined,
					duration: -1,
				}),
			),
		),
		{
			title: 'MTXs3LIAE24',
			source: 'youtube',
			artistId: null,
			coverUrl: null,
			duration: 0,
			youtubeMetadata: { videoId: 'MTXs3LIAE24' },
		},
	)

	for (const id of [
		'local::new',
		'youtube::',
		'youtube::1234567890!',
		'youtube::MTXs3LIAE24::extra',
		'bilibili::BV123::bad',
	])
		assert.equal(queueTrackToPayload(track(id)), null)
	assert.equal(
		queueTrackToPayload(track('bilibili::BV123::42')).bilibiliMetadata.cid,
		42,
	)
})
