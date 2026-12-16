import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import {
	DEFAULT_WINDOW_HEIGHT,
	DEFAULT_WINDOW_WIDTH,
	MIN_WINDOW_HEIGHT,
	MIN_WINDOW_WIDTH,
	resolveWindowBounds,
} from '../src/main/windowBounds.ts'
import { classifyPlaybackError } from '../src/renderer/utils/playbackError.ts'
import {
	MAX_SESSION_QUEUE_LENGTH,
	parsePlaybackSession,
	trimPlaybackSession,
} from '../src/renderer/utils/playbackSession.ts'
import {
	CUSTOMIZABLE_SHORTCUT_ACTIONS,
	DEFAULT_SHORTCUTS,
	SHORTCUT_LABELS,
	eventToShortcutCombo,
	formatShortcutCombo,
	hasDuplicateShortcuts,
	isShortcutAllowedInEditable,
	isValidShortcutCombo,
	matchDesktopShortcut,
	resolveShortcutBindings,
} from '../src/shared/shortcuts.ts'

// ---------------------------------------------------------------------------
// Playback session
// ---------------------------------------------------------------------------

function createTrack(overrides = {}) {
	return {
		uniqueKey: 'bilibili:BV1xx411c7mD:1',
		source: 'bilibili',
		title: '测试曲目',
		artistName: '测试 UP 主',
		coverUrl: 'https://i0.hdslb.com/bfs/archive/cover.jpg',
		duration: 215,
		scene: 'search',
		badges: ['hi-res'],
		...overrides,
	}
}

function createQueue(length) {
	return Array.from({ length }, (_, index) =>
		createTrack({ uniqueKey: `bilibili:track-${index}:1` }),
	)
}

// Sessions built here omit queueKind, matching data saved before it existed.
function createSession(overrides = {}) {
	return {
		queue: [createTrack()],
		currentIndex: 0,
		currentTime: 0,
		...overrides,
	}
}

function serializeSession(overrides = {}) {
	return JSON.stringify(createSession(overrides))
}

const QUEUE_KIND_CASES = [{ queueKind: 'roaming' }, { queueKind: 'similar' }]

void describe('playback session', () => {
	void test('parses a valid bilibili + youtube session', () => {
		const session = createSession({
			queue: [
				createTrack(),
				createTrack({
					uniqueKey: 'youtube:dQw4w9WgXcQ',
					source: 'youtube',
					title: 'YouTube Track',
					artistName: 'YouTube Artist',
					coverUrl: null,
					duration: 0,
					scene: 'library',
					badges: [],
				}),
			],
			currentIndex: 1,
			currentTime: 42.5,
		})

		assert.deepEqual(parsePlaybackSession(JSON.stringify(session)), {
			...session,
			queueKind: 'tracks',
		})
	})

	void test('accepts a queue of exactly MAX_SESSION_QUEUE_LENGTH tracks', () => {
		const raw = serializeSession({
			queue: createQueue(MAX_SESSION_QUEUE_LENGTH),
		})

		assert.equal(
			parsePlaybackSession(raw)?.queue.length,
			MAX_SESSION_QUEUE_LENGTH,
		)
	})

	void test('defaults a legacy session without queueKind to tracks', () => {
		const legacy = createSession()

		assert.equal('queueKind' in legacy, false)
		assert.equal(
			parsePlaybackSession(JSON.stringify(legacy))?.queueKind,
			'tracks',
		)
		assert.equal(trimPlaybackSession(legacy)?.queueKind, 'tracks')
	})

	for (const { queueKind } of QUEUE_KIND_CASES) {
		void test(`parses and trims a ${queueKind} session preserving queueKind`, () => {
			assert.equal(
				parsePlaybackSession(serializeSession({ queueKind }))?.queueKind,
				queueKind,
			)

			const trimmed = trimPlaybackSession(
				createSession({
					queue: createQueue(600),
					currentIndex: 300,
					queueKind,
				}),
			)

			assert.equal(trimmed?.queueKind, queueKind)

			const unselected = trimPlaybackSession(
				createSession({ currentIndex: -1, currentTime: 0, queueKind }),
			)

			assert.equal(unselected?.queueKind, queueKind)
		})
	}

	void test('parses an unselected non-empty queue', () => {
		const queue = createQueue(3)

		const raw = serializeSession({ queue, currentIndex: -1, currentTime: 0 })

		assert.deepEqual(parsePlaybackSession(raw), {
			queue,
			currentIndex: -1,
			currentTime: 0,
			queueKind: 'tracks',
		})
	})

	void test('trims an unselected 600-track queue to its first 500 tracks', () => {
		const queue = createQueue(600)

		const result = trimPlaybackSession({
			queue,
			currentIndex: -1,
			currentTime: 0,
		})

		assert.ok(result)
		assert.equal(result.queue.length, MAX_SESSION_QUEUE_LENGTH)
		assert.equal(result.queue[0].uniqueKey, queue[0].uniqueKey)
		assert.equal(
			result.queue[MAX_SESSION_QUEUE_LENGTH - 1].uniqueKey,
			queue[MAX_SESSION_QUEUE_LENGTH - 1].uniqueKey,
		)
		assert.equal(result.currentIndex, -1)
		assert.equal(result.currentTime, 0)
		assert.equal(result.queueKind, 'tracks')

		// The trimmed session must survive a save / restore round trip.
		assert.notEqual(parsePlaybackSession(JSON.stringify(result)), null)
	})

	const invalidCases = [
		{ name: 'malformed JSON', raw: '{"queue": [' },
		{ name: 'a null payload', raw: 'null' },
		{ name: 'an empty queue', raw: serializeSession({ queue: [] }) },
		{
			name: 'an out-of-range currentIndex',
			raw: serializeSession({ currentIndex: 1 }),
		},
		{
			name: 'a currentIndex below -1',
			raw: serializeSession({ currentIndex: -2 }),
		},
		{
			name: 'an unselected queue with currentTime > 0',
			raw: serializeSession({ currentIndex: -1, currentTime: 12 }),
		},
		{
			name: 'a float currentIndex',
			raw: serializeSession({ queue: createQueue(2), currentIndex: 0.5 }),
		},
		{
			name: 'a negative currentTime',
			raw: serializeSession({ currentTime: -1 }),
		},
		{
			name: 'an invalid queueKind',
			raw: serializeSession({ queueKind: 'podcast' }),
		},
		{
			name: 'an empty uniqueKey',
			raw: serializeSession({ queue: [createTrack({ uniqueKey: '' })] }),
		},
		{
			name: 'an invalid source',
			raw: serializeSession({ queue: [createTrack({ source: 'netease' })] }),
		},
		{
			name: 'a negative duration',
			raw: serializeSession({ queue: [createTrack({ duration: -1 })] }),
		},
		{
			name: 'non-string badges',
			raw: serializeSession({
				queue: [createTrack({ badges: ['hi-res', 1] })],
			}),
		},
		{
			name: 'a queue longer than MAX_SESSION_QUEUE_LENGTH',
			raw: serializeSession({
				queue: createQueue(MAX_SESSION_QUEUE_LENGTH + 1),
			}),
		},
	]

	for (const { name, raw } of invalidCases) {
		void test(`rejects ${name}`, () => {
			assert.equal(parsePlaybackSession(raw), null)
		})
	}

	void test('trims a 600-track queue around the current track', () => {
		const queue = createQueue(600)
		const original = queue[450]

		const result = trimPlaybackSession({
			queue,
			currentIndex: 450,
			currentTime: 30,
		})

		assert.ok(result)
		assert.equal(result.queue.length, 500)
		assert.equal(result.queue.length, MAX_SESSION_QUEUE_LENGTH)
		assert.equal(
			result.queue[result.currentIndex].uniqueKey,
			original.uniqueKey,
		)
		assert.equal(result.currentTime, 30)

		// The trimmed session must survive a save / restore round trip.
		assert.notEqual(parsePlaybackSession(JSON.stringify(result)), null)
	})

	void test('clamps negative and NaN currentTime to 0', () => {
		for (const currentTime of [-12, Number.NaN]) {
			const result = trimPlaybackSession(createSession({ currentTime }))

			assert.equal(result?.currentTime, 0)
		}
	})

	void test('returns null for an out-of-range currentIndex', () => {
		for (const currentIndex of [-2, 1, 0.5]) {
			assert.equal(trimPlaybackSession(createSession({ currentIndex })), null)
		}
	})
})

// ---------------------------------------------------------------------------
// Desktop shortcuts
// ---------------------------------------------------------------------------

function createInput(code, modifiers = {}) {
	return {
		code,
		ctrlKey: false,
		metaKey: false,
		altKey: false,
		shiftKey: false,
		repeat: false,
		defaultPrevented: false,
		...modifiers,
	}
}

const SHORTCUT_CASES = [
	{ name: 'Space', input: createInput('Space'), action: 'play-pause' },
	{
		name: 'Alt+ArrowLeft',
		input: createInput('ArrowLeft', { altKey: true }),
		action: 'prev',
	},
	{
		name: 'Alt+ArrowRight',
		input: createInput('ArrowRight', { altKey: true }),
		action: 'next',
	},
	{
		name: 'Shift+ArrowLeft',
		input: createInput('ArrowLeft', { shiftKey: true }),
		action: 'seek-back',
	},
	{
		name: 'Shift+ArrowRight',
		input: createInput('ArrowRight', { shiftKey: true }),
		action: 'seek-forward',
	},
	{
		name: 'Alt+ArrowUp',
		input: createInput('ArrowUp', { altKey: true }),
		action: 'volume-up',
	},
	{
		name: 'Alt+ArrowDown',
		input: createInput('ArrowDown', { altKey: true }),
		action: 'volume-down',
	},
	{ name: 'KeyM', input: createInput('KeyM'), action: 'mute' },
	{
		name: 'Ctrl+K',
		input: createInput('KeyK', { ctrlKey: true }),
		action: 'focus-search',
	},
	{
		name: 'Cmd+K',
		input: createInput('KeyK', { metaKey: true }),
		action: 'focus-search',
	},
	{
		name: 'Ctrl+L',
		input: createInput('KeyL', { ctrlKey: true }),
		action: 'toggle-queue',
	},
	{
		name: 'Cmd+L',
		input: createInput('KeyL', { metaKey: true }),
		action: 'toggle-queue',
	},
	{ name: 'Escape', input: createInput('Escape'), action: 'escape' },
]

const REPEATABLE_ACTIONS = new Set([
	'seek-back',
	'seek-forward',
	'volume-up',
	'volume-down',
])

void describe('desktop shortcuts', () => {
	for (const { name, input, action } of SHORTCUT_CASES) {
		void test(`matches ${name} as ${action}`, () => {
			assert.equal(matchDesktopShortcut(input), action)
		})
	}

	for (const { name, input, action } of SHORTCUT_CASES) {
		const repeatable = REPEATABLE_ACTIONS.has(action)

		void test(`${repeatable ? 'allows' : 'rejects'} key repeat for ${name}`, () => {
			assert.equal(
				matchDesktopShortcut({ ...input, repeat: true }),
				repeatable ? action : null,
			)
		})
	}

	void test('rejects events that were already handled', () => {
		for (const { input } of SHORTCUT_CASES) {
			assert.equal(
				matchDesktopShortcut({ ...input, defaultPrevented: true }),
				null,
			)
		}
	})

	void test('ignores every shortcut while an IME composition is active', () => {
		for (const { input } of SHORTCUT_CASES) {
			assert.equal(matchDesktopShortcut({ ...input, isComposing: true }), null)
		}
	})

	const conflictingCases = [
		{
			name: 'Ctrl+Alt+K',
			input: createInput('KeyK', { ctrlKey: true, altKey: true }),
		},
		{
			name: 'Shift+Space',
			input: createInput('Space', { shiftKey: true }),
		},
		{
			name: 'Cmd+Shift+L',
			input: createInput('KeyL', { metaKey: true, shiftKey: true }),
		},
		{
			name: 'Alt+Shift+ArrowLeft',
			input: createInput('ArrowLeft', { altKey: true, shiftKey: true }),
		},
		{
			name: 'Ctrl+M',
			input: createInput('KeyM', { ctrlKey: true }),
		},
	]

	for (const { name, input } of conflictingCases) {
		void test(`rejects conflicting modifiers ${name}`, () => {
			assert.equal(matchDesktopShortcut(input), null)
		})
	}

	void test('every customizable action has a valid, unique default and a label', () => {
		assert.ok(CUSTOMIZABLE_SHORTCUT_ACTIONS.length > 0)
		assert.equal(
			new Set(CUSTOMIZABLE_SHORTCUT_ACTIONS).size,
			CUSTOMIZABLE_SHORTCUT_ACTIONS.length,
		)
		assert.equal(
			Object.keys(DEFAULT_SHORTCUTS).length,
			CUSTOMIZABLE_SHORTCUT_ACTIONS.length,
		)
		assert.equal(
			Object.keys(SHORTCUT_LABELS).length,
			CUSTOMIZABLE_SHORTCUT_ACTIONS.length,
		)

		for (const action of CUSTOMIZABLE_SHORTCUT_ACTIONS) {
			const combo = DEFAULT_SHORTCUTS[action]
			const label = SHORTCUT_LABELS[action]

			assert.equal(isValidShortcutCombo(combo), true, `${action}: ${combo}`)
			assert.equal(
				Object.prototype.toString.call(label),
				'[object String]',
				action,
			)
			assert.notEqual(label.trim(), '', action)
		}

		const combos = CUSTOMIZABLE_SHORTCUT_ACTIONS.map(
			(action) => DEFAULT_SHORTCUTS[action],
		)

		const labels = CUSTOMIZABLE_SHORTCUT_ACTIONS.map(
			(action) => SHORTCUT_LABELS[action],
		)

		assert.equal(new Set(combos).size, combos.length)
		assert.equal(new Set(labels).size, labels.length)
	})
})

function assertValidUniqueBindings(bindings) {
	for (const action of CUSTOMIZABLE_SHORTCUT_ACTIONS) {
		assert.equal(isValidShortcutCombo(bindings[action]), true, action)
	}

	assert.equal(hasDuplicateShortcuts(bindings), false)
}

void describe('isValidShortcutCombo', () => {
	const validCombos = [
		{ name: 'Space', combo: 'Space' },
		{ name: 'Mod+KeyK', combo: 'Mod+KeyK' },
		{ name: 'Mod+Alt+Shift+ArrowLeft', combo: 'Mod+Alt+Shift+ArrowLeft' },
		{ name: 'F5', combo: 'F5' },
		{ name: 'BracketLeft', combo: 'BracketLeft' },
		{ name: 'NumpadEnter', combo: 'NumpadEnter' },
	]

	for (const { name, combo } of validCombos) {
		void test(`accepts ${name}`, () => {
			assert.equal(isValidShortcutCombo(combo), true)
		})
	}

	const invalidCombos = [
		{ name: 'an empty string', combo: '' },
		{ name: 'whitespace', combo: ' ' },
		{ name: 'whitespace inside the key', combo: 'Mod+ KeyK' },
		{ name: 'a trailing plus', combo: 'Mod+' },
		{ name: 'Escape', combo: 'Escape' },
		{ name: 'modifier-only ControlLeft', combo: 'ControlLeft' },
		{ name: 'modifier-only MetaLeft', combo: 'MetaLeft' },
		{ name: 'an unknown modifier Ctrl+KeyK', combo: 'Ctrl+KeyK' },
		{ name: 'a duplicate modifier Alt+Alt+KeyM', combo: 'Alt+Alt+KeyM' },
		{ name: 'out-of-order modifiers Shift+Alt+KeyM', combo: 'Shift+Alt+KeyM' },
		{ name: 'out-of-order modifiers Alt+Mod+KeyK', combo: 'Alt+Mod+KeyK' },
		{ name: 'an unknown key Mod+NoSuchKey', combo: 'Mod+NoSuchKey' },
		{ name: 'an unknown key UnknownKey', combo: 'UnknownKey' },
		{ name: 'an unsupported function key F13', combo: 'F13' },
	]

	for (const { name, combo } of invalidCombos) {
		void test(`rejects ${name}`, () => {
			assert.equal(isValidShortcutCombo(combo), false)
		})
	}
})

void describe('eventToShortcutCombo', () => {
	const comboCases = [
		{ name: 'Space', input: createInput('Space'), combo: 'Space' },
		{
			name: 'Ctrl+K',
			input: createInput('KeyK', { ctrlKey: true }),
			combo: 'Mod+KeyK',
		},
		{
			name: 'Cmd+K',
			input: createInput('KeyK', { metaKey: true }),
			combo: 'Mod+KeyK',
		},
		{
			name: 'Ctrl+Cmd+K',
			input: createInput('KeyK', { ctrlKey: true, metaKey: true }),
			combo: 'Mod+KeyK',
		},
		{
			name: 'Ctrl+Alt+Shift+ArrowLeft',
			input: createInput('ArrowLeft', {
				ctrlKey: true,
				altKey: true,
				shiftKey: true,
			}),
			combo: 'Mod+Alt+Shift+ArrowLeft',
		},
	]

	for (const { name, input, combo } of comboCases) {
		void test(`serializes ${name} as ${combo}`, () => {
			const result = eventToShortcutCombo(input)

			assert.equal(result, combo)
			assert.equal(isValidShortcutCombo(combo), true)
		})
	}

	const modifierOnlyCases = [
		{
			name: 'ControlLeft',
			input: createInput('ControlLeft', { ctrlKey: true }),
		},
		{ name: 'MetaRight', input: createInput('MetaRight', { metaKey: true }) },
		{ name: 'AltLeft', input: createInput('AltLeft', { altKey: true }) },
		{
			name: 'ShiftRight',
			input: createInput('ShiftRight', { shiftKey: true }),
		},
		{
			name: 'Ctrl+ShiftLeft',
			input: createInput('ShiftLeft', { ctrlKey: true, shiftKey: true }),
		},
	]

	for (const { name, input } of modifierOnlyCases) {
		void test(`ignores the modifier-only press ${name}`, () => {
			assert.equal(eventToShortcutCombo(input), null)
		})
	}

	void test('returns null for Escape', () => {
		assert.equal(eventToShortcutCombo(createInput('Escape')), null)
		assert.equal(
			eventToShortcutCombo(createInput('Escape', { ctrlKey: true })),
			null,
		)
	})

	void test('returns null while an IME composition is active', () => {
		assert.equal(
			eventToShortcutCombo(
				createInput('KeyK', { ctrlKey: true, isComposing: true }),
			),
			null,
		)
		assert.equal(
			eventToShortcutCombo(createInput('Space', { isComposing: true })),
			null,
		)
	})
})

void describe('isShortcutAllowedInEditable', () => {
	const editableCases = [
		{ name: 'KeyQ', input: createInput('KeyQ'), allowed: false },
		{
			name: 'Shift+KeyA',
			input: createInput('KeyA', { shiftKey: true }),
			allowed: false,
		},
		{
			name: 'Ctrl+K',
			input: createInput('KeyK', { ctrlKey: true }),
			allowed: true,
		},
		{
			name: 'Cmd+L',
			input: createInput('KeyL', { metaKey: true }),
			allowed: true,
		},
		{
			name: 'Alt+ArrowLeft',
			input: createInput('ArrowLeft', { altKey: true }),
			allowed: true,
		},
	]

	for (const { name, input, allowed } of editableCases) {
		void test(`${allowed ? 'allows' : 'blocks'} ${name} inside editable fields`, () => {
			assert.equal(isShortcutAllowedInEditable(input), allowed)
		})
	}

	void test('blocks AltGr+Q but keeps Ctrl+K, Cmd+L and Alt+ArrowLeft inside editable fields', () => {
		// Windows reports AltGr as Ctrl+Alt, and European layouts type printable characters with it.
		const altGrQ = createInput('KeyQ', { ctrlKey: true, altKey: true })

		assert.equal(isShortcutAllowedInEditable(altGrQ), false)

		const modifierShortcuts = [
			createInput('KeyK', { ctrlKey: true }),
			createInput('KeyL', { metaKey: true }),
			createInput('ArrowLeft', { altKey: true }),
		]

		for (const input of modifierShortcuts) {
			assert.equal(isShortcutAllowedInEditable(input), true, input.code)
		}
	})
})

void describe('formatShortcutCombo', () => {
	const formatCases = [
		{ combo: 'Mod+KeyK', label: 'Ctrl/Cmd + K' },
		{ combo: 'Alt+ArrowLeft', label: 'Alt + ←' },
		{ combo: 'Space', label: 'Space' },
		{ combo: 'Mod+Digit1', label: 'Ctrl/Cmd + 1' },
	]

	for (const { combo, label } of formatCases) {
		void test(`formats ${combo} as ${label}`, () => {
			assert.equal(formatShortcutCombo(combo), label)
		})
	}
})

void describe('resolveShortcutBindings', () => {
	void test('returns the defaults without overrides', () => {
		assert.deepEqual(resolveShortcutBindings(), DEFAULT_SHORTCUTS)
		assert.deepEqual(resolveShortcutBindings({}), DEFAULT_SHORTCUTS)
	})

	void test('applies valid overrides without mutating the defaults', () => {
		const snapshot = { ...DEFAULT_SHORTCUTS }

		const resolved = resolveShortcutBindings({
			'focus-search': 'Mod+KeyF',
			mute: 'Alt+KeyM',
		})

		assert.deepEqual(resolved, {
			...DEFAULT_SHORTCUTS,
			'focus-search': 'Mod+KeyF',
			mute: 'Alt+KeyM',
		})
		assert.deepEqual(DEFAULT_SHORTCUTS, snapshot)
		assertValidUniqueBindings(resolved)
	})

	void test('allows two actions to swap their default combos', () => {
		const resolved = resolveShortcutBindings({
			prev: DEFAULT_SHORTCUTS.next,
			next: DEFAULT_SHORTCUTS.prev,
		})

		assert.equal(resolved.prev, DEFAULT_SHORTCUTS.next)
		assert.equal(resolved.next, DEFAULT_SHORTCUTS.prev)
		assertValidUniqueBindings(resolved)
	})

	const invalidOverrides = [
		{ name: 'an empty combo', overrides: { mute: '' } },
		{ name: 'a whitespace combo', overrides: { mute: ' ' } },
		{ name: 'Escape', overrides: { 'play-pause': 'Escape' } },
		{
			name: 'a modifier-only combo',
			overrides: { 'focus-search': 'ControlLeft' },
		},
		{ name: 'a duplicate modifier', overrides: { mute: 'Alt+Alt+KeyM' } },
		{ name: 'out-of-order modifiers', overrides: { mute: 'Shift+Alt+KeyM' } },
		{ name: 'an unknown key', overrides: { mute: 'Mod+NoSuchKey' } },
	]

	for (const { name, overrides } of invalidOverrides) {
		void test(`ignores ${name}`, () => {
			assert.deepEqual(resolveShortcutBindings(overrides), DEFAULT_SHORTCUTS)
		})
	}

	void test('resolves an override that collides with another default', () => {
		const resolved = resolveShortcutBindings({
			'play-pause': DEFAULT_SHORTCUTS['focus-search'],
		})

		assert.equal(resolved['play-pause'], DEFAULT_SHORTCUTS['focus-search'])
		assert.notEqual(resolved['focus-search'], DEFAULT_SHORTCUTS['focus-search'])
		assertValidUniqueBindings(resolved)
	})

	void test('keeps the earlier override when two overrides collide', () => {
		const resolved = resolveShortcutBindings({
			prev: 'Alt+KeyP',
			next: 'Alt+KeyP',
		})

		assert.equal(resolved.prev, 'Alt+KeyP')
		assert.equal(resolved.next, DEFAULT_SHORTCUTS.next)
		assertValidUniqueBindings(resolved)
	})

	void test('keeps every action unique when all overrides share one combo', () => {
		const overrides = {}

		for (const action of CUSTOMIZABLE_SHORTCUT_ACTIONS) {
			overrides[action] = 'Mod+KeyK'
		}

		assertValidUniqueBindings(resolveShortcutBindings(overrides))
	})
})

void describe('hasDuplicateShortcuts', () => {
	void test('returns false for the defaults', () => {
		assert.equal(hasDuplicateShortcuts(DEFAULT_SHORTCUTS), false)
	})

	void test('returns true when two actions share a combo', () => {
		assert.equal(
			hasDuplicateShortcuts({
				...DEFAULT_SHORTCUTS,
				mute: DEFAULT_SHORTCUTS.prev,
			}),
			true,
		)
	})
})

void describe('custom shortcut bindings', () => {
	const customBindings = resolveShortcutBindings({
		'focus-search': 'Mod+KeyF',
		mute: 'Alt+KeyM',
	})

	void test('resolves the customized bindings', () => {
		assert.equal(customBindings['focus-search'], 'Mod+KeyF')
		assert.equal(customBindings.mute, 'Alt+KeyM')
		assertValidUniqueBindings(customBindings)
	})

	const customMatchCases = [
		{
			name: 'Ctrl+F',
			input: createInput('KeyF', { ctrlKey: true }),
			action: 'focus-search',
		},
		{
			name: 'Cmd+F',
			input: createInput('KeyF', { metaKey: true }),
			action: 'focus-search',
		},
		{
			name: 'Alt+M',
			input: createInput('KeyM', { altKey: true }),
			action: 'mute',
		},
		{
			name: 'Space (unchanged default)',
			input: createInput('Space'),
			action: 'play-pause',
		},
		{
			name: 'Ctrl+L (unchanged default)',
			input: createInput('KeyL', { ctrlKey: true }),
			action: 'toggle-queue',
		},
		{ name: 'Escape', input: createInput('Escape'), action: 'escape' },
	]

	for (const { name, input, action } of customMatchCases) {
		void test(`matches ${name} as ${action} with custom bindings`, () => {
			assert.equal(matchDesktopShortcut(input, customBindings), action)
		})
	}

	const replacedDefaultCases = [
		{ name: 'Ctrl+K', input: createInput('KeyK', { ctrlKey: true }) },
		{ name: 'Cmd+K', input: createInput('KeyK', { metaKey: true }) },
		{ name: 'KeyM', input: createInput('KeyM') },
	]

	for (const { name, input } of replacedDefaultCases) {
		void test(`no longer matches the replaced default ${name}`, () => {
			assert.equal(matchDesktopShortcut(input, customBindings), null)
		})
	}

	void test('still rejects key repeat for a rebound non-repeatable action', () => {
		assert.equal(
			matchDesktopShortcut(
				createInput('KeyM', { altKey: true, repeat: true }),
				customBindings,
			),
			null,
		)
	})
})

// ---------------------------------------------------------------------------
// Main window bounds
// ---------------------------------------------------------------------------

const PRIMARY = { x: 0, y: 0, width: 1920, height: 1040 }
const SECONDARY = { x: 1920, y: 0, width: 2560, height: 1400 }
const DISPLAYS = [PRIMARY, SECONDARY]

function assertInsideArea(bounds, area) {
	assert.ok(bounds.x >= area.x)
	assert.ok(bounds.y >= area.y)
	assert.ok(bounds.x + bounds.width <= area.x + area.width)
	assert.ok(bounds.y + bounds.height <= area.y + area.height)
}

void describe('main window bounds', () => {
	void test('uses the default size without a position when unsaved', () => {
		const result = resolveWindowBounds(undefined, DISPLAYS)

		assert.deepEqual(result, {
			width: DEFAULT_WINDOW_WIDTH,
			height: DEFAULT_WINDOW_HEIGHT,
		})
		assert.equal('x' in result, false)
		assert.equal('y' in result, false)
	})

	void test('clamps the default size to a small primary display', () => {
		const smallPrimary = { x: 0, y: 0, width: 1024, height: 700 }

		assert.deepEqual(resolveWindowBounds(undefined, [smallPrimary]), {
			width: 1024,
			height: 700,
		})
	})

	const invalidBounds = [
		{
			name: 'NaN x',
			saved: { x: Number.NaN, y: 0, width: 1200, height: 800 },
		},
		{
			name: 'infinite y',
			saved: { x: 0, y: Number.POSITIVE_INFINITY, width: 1200, height: 800 },
		},
		{
			name: 'negative width',
			saved: { x: 0, y: 0, width: -1200, height: 800 },
		},
		{
			name: 'negative height',
			saved: { x: 0, y: 0, width: 1200, height: -800 },
		},
		{
			name: 'zero width',
			saved: { x: 0, y: 0, width: 0, height: 800 },
		},
	]

	for (const { name, saved } of invalidBounds) {
		void test(`falls back to the default size for ${name}`, () => {
			const result = resolveWindowBounds(saved, DISPLAYS)

			assert.deepEqual(result, {
				width: DEFAULT_WINDOW_WIDTH,
				height: DEFAULT_WINDOW_HEIGHT,
			})
			assert.equal('x' in result, false)
		})
	}

	void test('restores valid bounds on a second monitor', () => {
		const saved = { x: 2100, y: 100, width: 1400, height: 900 }

		assert.deepEqual(resolveWindowBounds(saved, DISPLAYS), saved)
	})

	void test('clamps partially overhanging bounds inside that monitor', () => {
		const saved = { x: 4000, y: -50, width: 1200, height: 800 }
		const result = resolveWindowBounds(saved, DISPLAYS)

		assert.deepEqual(result, { x: 3280, y: 0, width: 1200, height: 800 })
		assertInsideArea(result, SECONDARY)
	})

	void test('drops the position of a disconnected monitor', () => {
		const saved = { x: -3000, y: 200, width: 2400, height: 1300 }
		const result = resolveWindowBounds(saved, [PRIMARY])

		assert.deepEqual(result, {
			width: PRIMARY.width,
			height: PRIMARY.height,
		})
		assert.equal('x' in result, false)
		assert.equal('y' in result, false)
	})

	void test('drops the position when less than 80px stays visible', () => {
		const saved = { x: 1860, y: 100, width: 1200, height: 800 }

		assert.deepEqual(resolveWindowBounds(saved, [PRIMARY]), {
			width: 1200,
			height: 800,
		})
	})

	void test('shrinks oversized bounds to the display work area', () => {
		const saved = { x: 100, y: 100, width: 5000, height: 3000 }
		const result = resolveWindowBounds(saved, [PRIMARY])

		assert.deepEqual(result, { x: 0, y: 0, width: 1920, height: 1040 })
		assertInsideArea(result, PRIMARY)
	})

	void test('grows undersized bounds to the minimum window size', () => {
		const saved = { x: 100, y: 100, width: 400, height: 300 }

		assert.deepEqual(resolveWindowBounds(saved, [PRIMARY]), {
			x: 100,
			y: 100,
			width: MIN_WINDOW_WIDTH,
			height: MIN_WINDOW_HEIGHT,
		})
	})

	void test('never exceeds a work area smaller than the minimum size', () => {
		const tinyDisplay = { x: 0, y: 0, width: 800, height: 600 }
		const saved = { x: 0, y: 0, width: 400, height: 300 }
		const result = resolveWindowBounds(saved, [tinyDisplay])

		assert.deepEqual(result, { x: 0, y: 0, width: 800, height: 600 })
		assertInsideArea(result, tinyDisplay)
	})
})

// ---------------------------------------------------------------------------
// Cross-source playback error classification
// ---------------------------------------------------------------------------

const ERROR_CASES = [
	{ source: 'bilibili', message: 'Sign in to Bilibili', category: 'auth' },
	{ source: 'bilibili', message: 'HTTP 412', category: 'risk' },
	{
		source: 'bilibili',
		message: 'Bilibili video has no playable part',
		category: 'unavailable',
	},
	{ source: 'bilibili', message: 'fetch failed', category: 'network' },
	{ source: 'bilibili', message: 'Audio decoder crashed', category: 'unknown' },
	{
		source: 'youtube',
		message: "Sign in to confirm you're not a bot",
		category: 'auth',
	},
	{
		source: 'youtube',
		message: 'YouTube client returned no audio format',
		category: 'unavailable',
	},
	{ source: 'youtube', message: 'YouTube audio HTTP 429', category: 'network' },
	{ source: 'youtube', message: 'Audio decoder crashed', category: 'unknown' },
]

void describe('playback error classification', () => {
	for (const { source, message, category } of ERROR_CASES) {
		void test(`classifies ${source} "${message}" as ${category}`, () => {
			const result = classifyPlaybackError(source, message)

			assert.equal(result.category, category)
			assert.equal(result.rawMessage, message)
			assert.notEqual(result.summary.trim(), '')
			assert.notEqual(result.actionHint.trim(), '')
		})
	}

	void test('uses a source-specific summary for unknown errors', () => {
		assert.equal(
			classifyPlaybackError('bilibili', 'Audio decoder crashed').summary,
			'B 站音频加载失败',
		)
		assert.equal(
			classifyPlaybackError('youtube', 'Audio decoder crashed').summary,
			'YouTube 音频加载失败',
		)
	})

	void test('preserves the untrimmed raw message', () => {
		const message = '  HTTP 412 Precondition Failed  '
		const result = classifyPlaybackError('bilibili', message)

		assert.equal(result.category, 'risk')
		assert.equal(result.rawMessage, message)
	})
})
