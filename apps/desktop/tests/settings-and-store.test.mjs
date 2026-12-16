import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { after, describe, test } from 'node:test'
import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'

// ---------------------------------------------------------------------------
// Bundle the main-process settings merge and the renderer player store
// ---------------------------------------------------------------------------

const APP_DIRECTORY = fileURLToPath(new URL('..', import.meta.url))

const ENTRY_SOURCE = [
	'export {',
	'	mergeDesktopSettings,',
	'	validateBackupSettings,',
	'	validateSettings,',
	"} from './src/main/storage'",
	"export { playerStore } from './src/renderer/stores/usePlayerStore'",
	'export {',
	'	CUSTOMIZABLE_SHORTCUT_ACTIONS,',
	'	DEFAULT_SHORTCUTS,',
	'	hasDuplicateShortcuts,',
	'	isValidShortcutCombo,',
	"} from './src/shared/shortcuts'",
].join('\n')

// storage.ts only reads `app` at runtime, and none of the tested paths call it.
const ELECTRON_STUB =
	"export const app = { isPackaged: false, getAppPath: () => '', getPath: () => '' }"

const electronStubPlugin = {
	name: 'electron-stub',
	setup(pluginBuild) {
		pluginBuild.onResolve({ filter: /^electron$/ }, () => ({
			path: 'electron',
			namespace: 'electron-stub',
		}))

		pluginBuild.onLoad({ filter: /.*/, namespace: 'electron-stub' }, () => ({
			contents: ELECTRON_STUB,
			loader: 'js',
		}))
	},
}

const directory = mkdtempSync(
	join(dirname(fileURLToPath(import.meta.url)), '.settings-and-store-'),
)

after(() => {
	rmSync(directory, { recursive: true, force: true })
})

const output = await build({
	absWorkingDir: APP_DIRECTORY,
	stdin: {
		contents: ENTRY_SOURCE,
		resolveDir: APP_DIRECTORY,
		sourcefile: 'settings-and-store-entry.ts',
		loader: 'ts',
	},
	bundle: true,
	platform: 'node',
	format: 'cjs',
	write: false,
	define: { 'import.meta.url': 'undefined' },
	external: ['node:sqlite'],
	plugins: [electronStubPlugin],
	target: 'node20',
})

const bundlePath = join(directory, 'settings-and-store.cjs')

writeFileSync(bundlePath, output.outputFiles[0].contents)

// The store only touches `window` for toast timers and settings persistence.
// Toast auto-dismiss timers are stubbed out: tests are synchronous, so no timer is scheduled.
globalThis.window = {
	setTimeout: () => 0,
	vvplayer: { settings: { update: () => Promise.resolve() } },
}

const {
	CUSTOMIZABLE_SHORTCUT_ACTIONS,
	DEFAULT_SHORTCUTS,
	hasDuplicateShortcuts,
	isValidShortcutCombo,
	mergeDesktopSettings,
	playerStore,
	validateBackupSettings,
	validateSettings,
} = createRequire(import.meta.url)(bundlePath)

function assertValidUniqueBindings(bindings) {
	for (const action of CUSTOMIZABLE_SHORTCUT_ACTIONS) {
		assert.equal(isValidShortcutCombo(bindings[action]), true, action)
	}

	assert.equal(hasDuplicateShortcuts(bindings), false)
}

// ---------------------------------------------------------------------------
// mergeDesktopSettings
// ---------------------------------------------------------------------------

const DEFAULT_SETTINGS = validateSettings({})

// settings.json written before closeToTray and shortcuts existed.
const LEGACY_LOCAL_JSON = JSON.stringify({
	radioQueueLength: DEFAULT_SETTINGS.radioQueueLength,
	volume: 0.35,
	playbackRate: 1.25,
	repeatMode: 'shuffle',
	defaultScene: 'vocaloid_cn',
	defaultSource: 'bilibili',
	themeMode: 'midnight-oled',
	accentPreset: 'miku',
	podcastAutoResume: false,
	podcastMinDurationSec: 300,
})

void describe('mergeDesktopSettings', () => {
	void test('keeps legacy local fields and the imported closeToTray / shortcuts', () => {
		const legacy = JSON.parse(LEGACY_LOCAL_JSON)

		const incoming = validateSettings({
			volume: 0.8,
			closeToTray: false,
			shortcuts: { ...DEFAULT_SHORTCUTS, mute: 'Alt+KeyM' },
		})

		const merged = mergeDesktopSettings(legacy, incoming)

		assert.deepEqual(merged, {
			...incoming,
			...legacy,
			closeToTray: false,
			shortcuts: { ...DEFAULT_SHORTCUTS, mute: 'Alt+KeyM' },
		})
		assert.equal(merged.volume, 0.35)
		assert.equal(merged.closeToTray, false)
		assert.equal(merged.shortcuts.mute, 'Alt+KeyM')
		assertValidUniqueBindings(merged.shortcuts)
	})

	void test('resolves partial local shortcuts colliding with imported ones deterministically', () => {
		const local = {
			volume: 0.5,
			shortcuts: { prev: 'Alt+KeyM', 'focus-search': 'Mod+KeyF' },
		}

		const incoming = validateSettings({
			shortcuts: { mute: 'Alt+KeyM', 'toggle-queue': 'Mod+KeyF' },
		})

		const merged = mergeDesktopSettings(local, incoming)

		// Earlier actions keep the shared combo; later ones fall back to their defaults.
		assert.deepEqual(merged, {
			...incoming,
			volume: 0.5,
			shortcuts: {
				...DEFAULT_SHORTCUTS,
				prev: 'Alt+KeyM',
				'focus-search': 'Mod+KeyF',
			},
		})
		assertValidUniqueBindings(merged.shortcuts)
		assert.deepEqual(mergeDesktopSettings(local, incoming), merged)
	})

	void test('validateBackupSettings accepts partial shortcuts and rejects invalid or duplicate ones', () => {
		const settings = validateBackupSettings({ shortcuts: { mute: 'Space' } })

		assertValidUniqueBindings(settings.shortcuts)

		assert.throws(
			() => validateBackupSettings({ shortcuts: { mute: 'Mod+NoSuchKey' } }),
			TypeError,
		)
		assert.throws(
			() =>
				validateBackupSettings({
					shortcuts: { mute: 'Space', 'play-pause': 'Space' },
				}),
			TypeError,
		)
	})

	void test('keeps both local and imported partial shortcut overrides without duplicates', () => {
		const localRaw = { shortcuts: { 'play-pause': 'KeyP' } }
		const incomingRaw = { shortcuts: { mute: 'Space' } }

		const merged = mergeDesktopSettings(
			localRaw,
			validateBackupSettings(incomingRaw),
			incomingRaw,
		)

		assert.equal(merged.shortcuts['play-pause'], 'KeyP')
		assert.equal(merged.shortcuts.mute, 'Space')
		assert.deepEqual(merged.shortcuts, {
			...DEFAULT_SHORTCUTS,
			'play-pause': 'KeyP',
			mute: 'Space',
		})
		assertValidUniqueBindings(merged.shortcuts)
	})
})

// ---------------------------------------------------------------------------
// playerStore
// ---------------------------------------------------------------------------

function createTrack(id) {
	return {
		uniqueKey: `bilibili:${id}:1`,
		source: 'bilibili',
		title: `曲目 ${id}`,
		artistName: '测试 UP 主',
		coverUrl: null,
		duration: 215,
		scene: 'search',
		badges: [],
	}
}

const TRACK_A = createTrack('A')
const TRACK_B = createTrack('B')
const TRACK_C = createTrack('C')
const TRACK_D = createTrack('D')

const INITIAL_STATE = playerStore.getState()

function resetStore(patch = {}) {
	playerStore.setState({ ...INITIAL_STATE, ...patch }, true)
}

function keysOf(tracks) {
	return tracks.map(({ uniqueKey }) => uniqueKey)
}

function currentKey() {
	const { queue, currentIndex } = playerStore.getState()

	return queue[currentIndex]?.uniqueKey
}

void describe('playerStore', () => {
	void test('restores an unselected roaming queue without starting playback', () => {
		resetStore()

		playerStore.getState().restoreSession({
			queue: [TRACK_A, TRACK_B, TRACK_C],
			currentIndex: -1,
			currentTime: 0,
			queueKind: 'roaming',
		})

		const state = playerStore.getState()

		assert.deepEqual(keysOf(state.queue), keysOf([TRACK_A, TRACK_B, TRACK_C]))
		assert.equal(state.currentIndex, -1)
		assert.equal(state.currentTime, 0)
		assert.equal(state.isPlaying, false)
		assert.equal(state.isLoadingStream, false)
		assert.equal(state.streamError, null)
		assert.equal(state.queueKind, 'roaming')
	})

	void test('retrying a failed track keeps its playback position', () => {
		resetStore({
			queue: [TRACK_A, TRACK_B],
			currentIndex: 1,
			currentTime: 91,
			duration: TRACK_B.duration,
			playbackId: 7,
			isPlaying: false,
			streamError: 'HTTP 412',
		})

		playerStore.getState().togglePlay()

		const state = playerStore.getState()

		assert.equal(state.playbackId, 8)
		assert.equal(state.streamError, null)
		assert.equal(state.isPlaying, true)
		assert.equal(state.currentIndex, 1)
		assert.equal(state.currentTime, 91)
	})

	void test('shuffle visits every track once and prev retraces the played order', (t) => {
		t.mock.method(Math, 'random', () => 0)

		resetStore({
			queue: [TRACK_A, TRACK_B, TRACK_C],
			currentIndex: 0,
			repeatMode: 'shuffle',
		})

		const { next, prev } = playerStore.getState()

		next()
		assert.equal(currentKey(), TRACK_B.uniqueKey)

		next()
		assert.equal(currentKey(), TRACK_C.uniqueKey)

		prev()
		assert.equal(currentKey(), TRACK_B.uniqueKey)

		prev()
		assert.equal(currentKey(), TRACK_A.uniqueKey)
	})

	void test('shuffle never repeats before exhaustion for any random order', () => {
		for (let round = 0; round < 25; round += 1) {
			resetStore({
				queue: [TRACK_A, TRACK_B, TRACK_C],
				currentIndex: 0,
				repeatMode: 'shuffle',
			})

			const { next, prev } = playerStore.getState()
			const played = [currentKey()]

			next()
			played.push(currentKey())
			next()
			played.push(currentKey())

			assert.equal(new Set(played).size, 3)

			prev()
			assert.equal(currentKey(), played[1])

			prev()
			assert.equal(currentKey(), played[0])
		}
	})

	void test('playNext inserts a new track right after the current one', () => {
		resetStore({
			queue: [TRACK_A, TRACK_B, TRACK_C],
			currentIndex: 0,
			playbackId: 3,
			isPlaying: true,
		})

		playerStore.getState().playNext(TRACK_D)

		const state = playerStore.getState()

		assert.deepEqual(
			keysOf(state.queue),
			keysOf([TRACK_A, TRACK_D, TRACK_B, TRACK_C]),
		)
		assert.equal(currentKey(), TRACK_A.uniqueKey)
		assert.equal(state.playbackId, 3)
		assert.equal(state.isPlaying, true)
	})

	void test('playNext moves an existing track right after the current one', () => {
		resetStore({
			queue: [TRACK_A, TRACK_B, TRACK_C],
			currentIndex: 1,
			playbackId: 3,
		})

		playerStore.getState().playNext(TRACK_A)

		const state = playerStore.getState()

		assert.deepEqual(keysOf(state.queue), keysOf([TRACK_B, TRACK_A, TRACK_C]))
		assert.equal(state.currentIndex, 0)
		assert.equal(currentKey(), TRACK_B.uniqueKey)
		assert.equal(state.playbackId, 3)
	})

	void test('moveInQueue reorders tracks and follows the playing track', () => {
		resetStore({
			queue: [TRACK_A, TRACK_B, TRACK_C, TRACK_D],
			currentIndex: 1,
			playbackId: 5,
		})

		const { moveInQueue } = playerStore.getState()

		moveInQueue(1, 3)

		assert.deepEqual(
			keysOf(playerStore.getState().queue),
			keysOf([TRACK_A, TRACK_C, TRACK_D, TRACK_B]),
		)
		assert.equal(playerStore.getState().currentIndex, 3)

		moveInQueue(2, 0)

		assert.deepEqual(
			keysOf(playerStore.getState().queue),
			keysOf([TRACK_D, TRACK_A, TRACK_C, TRACK_B]),
		)
		assert.equal(playerStore.getState().currentIndex, 3)
		assert.equal(currentKey(), TRACK_B.uniqueKey)
		assert.equal(playerStore.getState().playbackId, 5)
	})

	void test('shuffle plays a Play Next track instead of the random pick', (t) => {
		t.mock.method(Math, 'random', () => 0)

		resetStore({
			queue: [TRACK_A, TRACK_B, TRACK_C, TRACK_D],
			currentIndex: 0,
			repeatMode: 'shuffle',
		})

		const { next, playNext } = playerStore.getState()

		next()
		assert.equal(currentKey(), TRACK_B.uniqueKey)

		// With Math.random() pinned to 0, the shuffle cycle alone would pick C here.
		playNext(TRACK_D)
		next()
		assert.equal(currentKey(), TRACK_D.uniqueKey)
	})

	void test('shuffle prev after a manual pick returns to the track played before it', (t) => {
		t.mock.method(Math, 'random', () => 0)

		resetStore({
			queue: [TRACK_A, TRACK_B, TRACK_C, TRACK_D],
			currentIndex: 0,
			repeatMode: 'shuffle',
		})

		const { next, playTrack, prev } = playerStore.getState()

		next()
		assert.equal(currentKey(), TRACK_B.uniqueKey)

		playTrack(TRACK_D)
		assert.equal(currentKey(), TRACK_D.uniqueKey)

		prev()
		assert.equal(currentKey(), TRACK_B.uniqueKey)

		prev()
		assert.equal(currentKey(), TRACK_A.uniqueKey)
	})
})
