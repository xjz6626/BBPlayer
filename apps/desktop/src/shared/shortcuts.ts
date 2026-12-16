export type CustomizableShortcutAction =
	| 'play-pause'
	| 'prev'
	| 'next'
	| 'seek-back'
	| 'seek-forward'
	| 'volume-up'
	| 'volume-down'
	| 'mute'
	| 'focus-search'
	| 'toggle-queue'

export type DesktopShortcutAction = CustomizableShortcutAction | 'escape'

export type ShortcutBindings = Record<CustomizableShortcutAction, string>

export interface ShortcutInput {
	code: string
	ctrlKey: boolean
	metaKey: boolean
	altKey: boolean
	shiftKey: boolean
	repeat: boolean
	defaultPrevented: boolean
	isComposing?: boolean
}

export const CUSTOMIZABLE_SHORTCUT_ACTIONS: readonly CustomizableShortcutAction[] =
	[
		'play-pause',
		'prev',
		'next',
		'seek-back',
		'seek-forward',
		'volume-up',
		'volume-down',
		'mute',
		'focus-search',
		'toggle-queue',
	]

export const DEFAULT_SHORTCUTS: ShortcutBindings = {
	'play-pause': 'Space',
	prev: 'Alt+ArrowLeft',
	next: 'Alt+ArrowRight',
	'seek-back': 'Shift+ArrowLeft',
	'seek-forward': 'Shift+ArrowRight',
	'volume-up': 'Alt+ArrowUp',
	'volume-down': 'Alt+ArrowDown',
	mute: 'KeyM',
	'focus-search': 'Mod+KeyK',
	'toggle-queue': 'Mod+KeyL',
}

export const SHORTCUT_LABELS: Record<CustomizableShortcutAction, string> = {
	'play-pause': '播放 / 暂停',
	prev: '上一首',
	next: '下一首',
	'seek-back': '快退 5 秒',
	'seek-forward': '快进 5 秒',
	'volume-up': '音量加 5%',
	'volume-down': '音量减 5%',
	mute: '静音 / 取消静音',
	'focus-search': '聚焦全局搜索',
	'toggle-queue': '打开 / 收起播放队列',
}

const MODIFIER_ORDER: readonly string[] = ['Mod', 'Alt', 'Shift']

const SHORTCUT_CODE_PATTERNS: readonly RegExp[] = [
	/^Key[A-Z]$/,
	/^Digit[0-9]$/,
	/^Numpad[0-9]$/,
	/^F(?:[1-9]|1[0-2])$/,
]

const NAMED_SHORTCUT_CODES: ReadonlySet<string> = new Set([
	'Space',
	'Enter',
	'Backspace',
	'Tab',
	'Home',
	'End',
	'PageUp',
	'PageDown',
	'Insert',
	'Delete',
	'ArrowUp',
	'ArrowDown',
	'ArrowLeft',
	'ArrowRight',
	'Minus',
	'Equal',
	'BracketLeft',
	'BracketRight',
	'Backslash',
	'Semicolon',
	'Quote',
	'Comma',
	'Period',
	'Slash',
	'Backquote',
	'NumpadAdd',
	'NumpadSubtract',
	'NumpadMultiply',
	'NumpadDivide',
	'NumpadDecimal',
	'NumpadEnter',
])

const REPEATABLE_ACTIONS: ReadonlySet<CustomizableShortcutAction> =
	new Set<CustomizableShortcutAction>([
		'seek-back',
		'seek-forward',
		'volume-up',
		'volume-down',
	])

const SHORTCUT_TOKEN_LABELS: ReadonlyMap<string, string> = new Map([
	['Mod', 'Ctrl/Cmd'],
	['ArrowLeft', '←'],
	['ArrowRight', '→'],
	['ArrowUp', '↑'],
	['ArrowDown', '↓'],
	['Space', 'Space'],
])

function isAllowedShortcutCode(code: string): boolean {
	return (
		NAMED_SHORTCUT_CODES.has(code) ||
		SHORTCUT_CODE_PATTERNS.some((pattern) => pattern.test(code))
	)
}

export function isValidShortcutCombo(combo: string): boolean {
	if (
		Object.prototype.toString.call(combo) !== '[object String]' ||
		combo.length === 0
	)
		return false

	const modifiers = combo.split('+')
	const code = modifiers.pop() ?? ''

	if (!isAllowedShortcutCode(code)) return false

	let previousIndex = -1

	for (const modifier of modifiers) {
		const index = MODIFIER_ORDER.indexOf(modifier)

		// 未知修饰键（-1）、重复或乱序都会让 index 不再严格递增
		if (index <= previousIndex) return false

		previousIndex = index
	}

	return true
}

export function eventToShortcutCombo(input: ShortcutInput): string | null {
	if (input.isComposing === true) return null

	const tokens: string[] = []

	if (input.ctrlKey || input.metaKey) tokens.push('Mod')

	if (input.altKey) tokens.push('Alt')

	if (input.shiftKey) tokens.push('Shift')

	tokens.push(input.code)

	const combo = tokens.join('+')

	return isValidShortcutCombo(combo) ? combo : null
}

export function hasDuplicateShortcuts(bindings: ShortcutBindings): boolean {
	const combos = CUSTOMIZABLE_SHORTCUT_ACTIONS.map((action) => bindings[action])

	return new Set(combos).size !== combos.length
}

/**
 * 分三轮解析：
 * 1. 按动作顺序接受合法且互不冲突的覆盖值（靠前的覆盖优先）；
 * 2. 其余动作若自身默认值未被占用，则保留自身默认值；
 * 3. 仍未分配的动作（自身默认值已被覆盖值占用）退回到第一个未被占用的默认组合。
 * 10 个默认组合互不相同，因此剩余动作总能拿到一个不冲突的组合。
 */
export function resolveShortcutBindings(
	overrides?: Partial<ShortcutBindings>,
): ShortcutBindings {
	const resolved: ShortcutBindings = { ...DEFAULT_SHORTCUTS }
	const claimed = new Set<string>()
	const pending: CustomizableShortcutAction[] = []

	for (const action of CUSTOMIZABLE_SHORTCUT_ACTIONS) {
		const candidate = overrides?.[action]

		if (
			candidate !== undefined &&
			isValidShortcutCombo(candidate) &&
			!claimed.has(candidate)
		) {
			resolved[action] = candidate
			claimed.add(candidate)
		} else {
			pending.push(action)
		}
	}

	const displaced: CustomizableShortcutAction[] = []

	for (const action of pending) {
		const ownDefault = DEFAULT_SHORTCUTS[action]

		if (claimed.has(ownDefault)) {
			displaced.push(action)
		} else {
			resolved[action] = ownDefault
			claimed.add(ownDefault)
		}
	}

	const defaultCombos = CUSTOMIZABLE_SHORTCUT_ACTIONS.map(
		(action) => DEFAULT_SHORTCUTS[action],
	)

	for (const action of displaced) {
		const fallback =
			defaultCombos.find((combo) => !claimed.has(combo)) ??
			DEFAULT_SHORTCUTS[action]

		resolved[action] = fallback
		claimed.add(fallback)
	}

	return resolved
}

function formatShortcutToken(token: string): string {
	const label = SHORTCUT_TOKEN_LABELS.get(token)

	if (label !== undefined) return label

	if (/^Key[A-Z]$/.test(token)) return token.slice(3)

	if (/^Digit\d$/.test(token)) return token.slice(5)

	return token
}

export function formatShortcutCombo(combo: string): string {
	return combo.split('+').map(formatShortcutToken).join(' + ')
}

export function matchDesktopShortcut(
	input: ShortcutInput,
	bindings: ShortcutBindings = DEFAULT_SHORTCUTS,
): DesktopShortcutAction | null {
	if (input.isComposing === true) return null

	if (input.defaultPrevented) return null

	const hasModifier =
		input.ctrlKey || input.metaKey || input.altKey || input.shiftKey

	if (input.code === 'Escape' && !hasModifier)
		return input.repeat ? null : 'escape'

	const combo = eventToShortcutCombo(input)

	if (combo === null) return null

	const action = CUSTOMIZABLE_SHORTCUT_ACTIONS.find(
		(candidate) => bindings[candidate] === combo,
	)

	if (action === undefined) return null

	if (input.repeat && !REPEATABLE_ACTIONS.has(action)) return null

	return action
}

export function isShortcutAllowedInEditable(input: ShortcutInput): boolean {
	const hasCommandModifier = input.ctrlKey || input.metaKey || input.altKey

	// Windows/Linux AltGr reports Ctrl+Alt while typing printable characters (AltGr+Q → @).
	const isAltGraph = input.ctrlKey && input.altKey

	return hasCommandModifier && !isAltGraph
}
