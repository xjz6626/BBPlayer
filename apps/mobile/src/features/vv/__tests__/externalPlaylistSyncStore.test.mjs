import assert from 'node:assert/strict'
import test from 'node:test'

import { tsModuleLoader } from '../../../test/loadTsModule.mjs'

const storageKey = 'external-playlist-sync-storage'

const track = {
	id: 'track',
	title: 'Song',
	artists: ['Artist'],
	album: 'Album',
	coverUrl: '',
}

const result = { track, matchedVideo: null }

function createSyncStore(persisted) {
	let store
	const writes = []
	const storage = new Map(persisted ? [[storageKey, persisted]] : [])

	const load = tsModuleLoader({
		react: {
			createContext: () => ({ Provider: () => null }),
			useState: (initialize) => {
				store = initialize()

				return [store]
			},
		},
		'@/utils/mmkv': {
			zustandStorage: {
				getItem: (key) => storage.get(key) ?? null,
				setItem: (key, value) => {
					writes.push(value)
					storage.set(key, value)
				},
				removeItem: (key) => storage.delete(key),
			},
		},
	})

	const { ExternalPlaylistSyncStoreProvider } = load(
		new URL(
			'../../../hooks/stores/useExternalPlaylistSyncStore.tsx',
			import.meta.url,
		),
	)

	ExternalPlaylistSyncStoreProvider({ children: null })

	return { store, writes, storage }
}

void test('progress and syncing updates never serialize persisted sessions', () => {
	const { store, writes } = createSyncStore()
	let serializations = 0

	const serializableResult = {
		...result,
		toJSON() {
			serializations++

			return result
		},
	}

	store.getState().setSessionKey('netease:1', 2)
	store.getState().setSyncing(true)
	store.getState().setProgress(0, 2)
	assert.equal(writes.length, 0)

	store.getState().setResult(0, serializableResult)
	assert.equal(writes.length, 1)
	assert.equal(serializations, 1)
	store.getState().setProgress(1, 2)
	store.getState().setSyncing(false)
	store.getState().setSessionKey('netease:1', 2)
	assert.equal(writes.length, 1)
	assert.equal(serializations, 1)
	assert.equal(store.getState().progress, 0.5)
	assert.deepEqual(Object.keys(JSON.parse(writes[0]).state), ['sessions'])
})

void test('existing persisted sessions restore synchronously and session edits persist once', () => {
	const persisted = JSON.stringify({
		state: {
			sessions: { 'netease:1': { results: { 0: result }, updatedAt: 123 } },
		},
		version: 0,
	})

	const { store, writes } = createSyncStore(persisted)
	store.getState().setSessionKey('netease:1', 2)
	assert.equal(store.getState().results[0].track.title, 'Song')
	assert.equal(store.getState().progress, 0.5)
	assert.equal(writes.length, 0)

	store.getState().setSessionKey('qq:2', 1)
	assert.deepEqual(Object.keys(store.getState().results), [])
	store.getState().setResult(0, result)
	assert.equal(writes.length, 1)
	assert.deepEqual(Object.keys(JSON.parse(writes[0]).state.sessions).sort(), [
		'netease:1',
		'qq:2',
	])

	store.getState().reset()
	assert.equal(writes.length, 2)
	assert.deepEqual(
		Object.keys(JSON.parse(writes[1]).state.sessions['qq:2'].results),
		[],
	)
	store.getState().clearSession()
	assert.equal(writes.length, 3)
	assert.deepEqual(Object.keys(JSON.parse(writes[2]).state.sessions), [
		'netease:1',
	])
	store.getState().setSessionKey('netease:1', 2)
	assert.equal(store.getState().results[0].track.title, 'Song')
})
