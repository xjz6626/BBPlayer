import assert from 'node:assert/strict'
import test from 'node:test'

import { tsModuleLoader } from '../../../test/loadTsModule.mjs'

const {
	YOUTUBE_TAG_TTL,
	YOUTUBE_EMPTY_TAG_TTL,
	YOUTUBE_TAG_CACHE_LIMIT,
	YOUTUBE_TAG_PERSIST_DELAY,
} = tsModuleLoader()('features/vv/youtubeTagCache.ts')

const create = (dependencies) =>
	tsModuleLoader()('features/vv/youtubeTagCache.ts').createYouTubeTagCache(
		dependencies,
	)

const tags = {
	title: '新曲 (feat. 初音ミク)',
	keywords: ['初音ミク'],
	shortDescription: 'Vocal: 初音ミク',
	author: 'P主',
}

const tick = () => new Promise(setImmediate)

void test('cache provides synchronous persisted metadata and enforces TTL and corruption guards', () => {
	const now = 2 * YOUTUBE_TAG_TTL

	const cache = create({
		read: () =>
			JSON.stringify([
				{ id: 'MTXs3LIAE24', updatedAt: now - 1, tags },
				{ id: 'expired0000', updatedAt: now - YOUTUBE_TAG_TTL, tags },
				{ id: 'future00000', updatedAt: now + 1, tags },
				{ id: 'bad', updatedAt: now, tags },
				null,
			]),
		write: () => {},
		fetch: async () => {
			throw new Error('must not fetch')
		},
		now: () => now,
	})

	assert.equal(cache.get('MTXs3LIAE24').keywords[0], '初音ミク')
	assert.equal(cache.get('expired0000'), undefined)
	assert.equal(cache.get('future00000'), undefined)

	for (const read of ['not json', '{}', 'null'])
		assert.equal(
			create({
				read: () => read,
				write: () => {},
				fetch: async () => tags,
			}).get('MTXs3LIAE24'),
			undefined,
		)
})

void test('one shared queue deduplicates requests, caps concurrency at two and only notifies matching subscribers', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] })
	const resolves = []
	const calls = []
	let persisted

	const cache = create({
		read: () => undefined,
		write: (value) => {
			persisted = value
		},
		fetch: (id) =>
			new Promise((resolve) => {
				calls.push(id)
				resolves.push(resolve)
			}),
	})

	let notifications = 0
	const unsubscribe = cache.subscribe('MTXs3LIAE24', () => notifications++)
	let unrelated = 0
	cache.subscribe('ccccccccccc', () => unrelated++)
	const first = cache.load('MTXs3LIAE24')
	assert.equal(cache.load('MTXs3LIAE24'), first)
	const second = cache.load('aaaaaaaaaaa')
	const third = cache.load('bbbbbbbbbbb')
	assert.deepEqual(calls, ['MTXs3LIAE24', 'aaaaaaaaaaa'])
	resolves[0](tags)
	await first
	await tick()
	assert.deepEqual(calls, ['MTXs3LIAE24', 'aaaaaaaaaaa', 'bbbbbbbbbbb'])
	resolves[1](tags)
	resolves[2](tags)
	await Promise.all([second, third])
	assert.equal(notifications, 1)
	assert.equal(unrelated, 0)
	assert.equal(cache.snapshot('MTXs3LIAE24'), tags)
	assert.equal(cache.snapshot('MTXs3LIAE24'), cache.snapshot('MTXs3LIAE24'))
	await cache.load('MTXs3LIAE24')
	assert.equal(calls.length, 3)
	assert.equal(persisted, undefined)
	t.mock.timers.tick(YOUTUBE_TAG_PERSIST_DELAY)
	assert.equal(JSON.parse(persisted).length, 3)
	assert.equal(JSON.parse(persisted)[0].tags.title, tags.title)
	unsubscribe()
})

void test('empty metadata expires after fifteen minutes and never survives in persisted storage', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] })
	let now = 1
	let calls = 0
	const writes = []

	const empty = {
		title: '',
		keywords: [],
		shortDescription: '',
		author: 'Producer',
	}

	const cache = create({
		read: () =>
			JSON.stringify([
				{ id: '00000000001', updatedAt: now, tags: empty },
				{
					id: '00000000002',
					updatedAt: now,
					tags: { keywords: [], shortDescription: '' },
				},
			]),
		write: (value) => writes.push(JSON.parse(value)),
		fetch: async (id) => {
			calls++

			return id === '00000000003' ? tags : empty
		},
		now: () => now,
	})

	assert.equal(cache.get('00000000001'), undefined)
	assert.equal(cache.get('00000000002'), undefined)
	await cache.load('00000000001')
	assert.equal(writes.length, 0)
	assert(cache.get('00000000001'))
	now += YOUTUBE_EMPTY_TAG_TTL - 1
	await cache.load('00000000001')
	assert.equal(calls, 1)
	now++
	await cache.load('00000000001')
	assert.equal(calls, 2)
	await cache.load('00000000003')
	t.mock.timers.tick(YOUTUBE_TAG_PERSIST_DELAY)
	assert.deepEqual(
		writes.at(-1).map((entry) => entry.id),
		['00000000003'],
	)
})

void test('title-only metadata is useful and retains the full cache TTL', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] })
	let now = 1
	let persisted

	const titleOnly = {
		title: '新曲 (feat. GUMI)',
		keywords: [],
		shortDescription: '',
		author: '',
	}

	const cache = create({
		read: () => undefined,
		write: (value) => {
			persisted = value
		},
		fetch: async () => titleOnly,
		now: () => now,
	})

	await cache.load('00000000001')
	t.mock.timers.tick(YOUTUBE_TAG_PERSIST_DELAY)
	now += YOUTUBE_EMPTY_TAG_TTL
	assert.equal(cache.get('00000000001'), titleOnly)
	assert.equal(JSON.parse(persisted)[0].tags.title, titleOnly.title)
	now += YOUTUBE_TAG_TTL
	assert.equal(cache.get('00000000001'), undefined)
})

void test('a full waiting queue drops oldest unstarted jobs, resolves them and allows retry', async () => {
	const calls = []
	const releases = []

	const cache = create({
		read: () => undefined,
		write: () => {},
		fetch: (id) =>
			new Promise((resolve) => {
				calls.push(id)
				releases.push(() => resolve(tags))
			}),
	})

	const ids = Array.from({ length: 28 }, (_, n) => String(n).padStart(11, '0'))
	const jobs = ids.map((id) => cache.load(id))
	assert.deepEqual(calls, ids.slice(0, 2))
	assert.equal(await jobs[2], undefined)
	assert.equal(await jobs[3], undefined)
	const retry = cache.load(ids[2])
	assert.notEqual(retry, jobs[2])
	assert.equal(await jobs[4], undefined)

	for (let index = 0; index < 26; index++) {
		releases[index]()
		await tick()
	}

	await Promise.all([...jobs, retry])
	assert.deepEqual(calls, [...ids.slice(0, 2), ...ids.slice(5), ids[2]])
})

void test('LRU keeps recently used songs within 500 entries and expiration triggers refetch', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] })
	let now = 1
	let persisted
	let calls = 0

	const cache = create({
		read: () =>
			JSON.stringify(
				Array.from({ length: YOUTUBE_TAG_CACHE_LIMIT }, (_, n) => ({
					id: String(n).padStart(11, '0'),
					updatedAt: now,
					tags,
				})),
			),
		write: (value) => {
			persisted = value
		},
		fetch: async () => {
			calls++

			return tags
		},
		now: () => now,
	})

	cache.get('00000000000')
	await cache.load('MTXs3LIAE24')
	t.mock.timers.tick(YOUTUBE_TAG_PERSIST_DELAY)
	assert(cache.get('00000000000'))
	assert.equal(cache.get('00000000001'), undefined)
	assert.equal(JSON.parse(persisted).length, 500)
	now += YOUTUBE_TAG_TTL
	assert.equal(cache.get('MTXs3LIAE24'), undefined)
	await cache.load('MTXs3LIAE24')
	assert.equal(calls, 2)
})

void test('failures are silent, rate limited and recover after cooldown; storage failure retains memory', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] })
	let calls = 0
	let now = 0

	const cache = create({
		read: () => undefined,
		write: () => {
			throw new Error('disk full')
		},
		now: () => now,
		fetch: async () => {
			if (++calls === 1) throw new Error('offline')

			return tags
		},
	})

	assert.equal(await cache.load('MTXs3LIAE24'), undefined)
	assert.equal(await cache.load('MTXs3LIAE24'), undefined)
	assert.equal(calls, 1)
	now += 5 * 60 * 1000
	assert.equal((await cache.load('MTXs3LIAE24')).author, 'P主')
	t.mock.timers.tick(YOUTUBE_TAG_PERSIST_DELAY)
	assert(cache.get('MTXs3LIAE24'))
	assert.equal(await cache.load('invalid'), undefined)
	assert.equal(calls, 2)
})

void test('a burst batches persistence while metadata and subscriptions update immediately', async (t) => {
	t.mock.timers.enable({ apis: ['setTimeout'] })
	const writes = []

	const cache = create({
		read: () => undefined,
		write: (value) => writes.push(JSON.parse(value)),
		fetch: async () => tags,
	})

	let notifications = 0
	const unsubscribe = cache.subscribe('00000000000', () => notifications++)
	await Promise.all(
		Array.from({ length: 10 }, (_, n) =>
			cache.load(String(n).padStart(11, '0')),
		),
	)
	assert.equal(cache.snapshot('00000000000'), tags)
	assert.equal(notifications, 1)
	assert.equal(writes.length, 0)
	t.mock.timers.tick(YOUTUBE_TAG_PERSIST_DELAY - 1)
	assert.equal(writes.length, 0)
	t.mock.timers.tick(1)
	assert.equal(writes.length, 1)
	assert.equal(writes[0].length, 10)
	unsubscribe()
	await cache.load('00000000010')
	t.mock.timers.tick(YOUTUBE_TAG_PERSIST_DELAY)
	assert.equal(writes.length, 2)
	assert.equal(notifications, 1)
})
