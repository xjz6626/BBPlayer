import { randomUUID } from 'node:crypto'
import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	renameSync,
	rmSync,
	writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'

import {
	DEFAULT_RADIO_QUEUE_LENGTH,
	normalizeRadioQueueLength,
	type UnifiedTrack,
	type WeeklyVocalRankResult,
} from '@bbplayer/vv-core'
import { app } from 'electron'
import type { Rectangle } from 'electron'

import type {
	DesktopSettings,
	BackupRestoreMode,
	LocalPlaylist,
	PlayHistoryEntry,
	ResumePosition,
	LyricSource,
	OverlayConfig,
} from '../shared/ipc'
import {
	CUSTOMIZABLE_SHORTCUT_ACTIONS,
	DEFAULT_SHORTCUTS,
	hasDuplicateShortcuts,
	isValidShortcutCombo,
	resolveShortcutBindings,
} from '../shared/shortcuts'

import type { MainWindowState } from './windowBounds'

const DEFAULT_SETTINGS: DesktopSettings = {
	radioQueueLength: DEFAULT_RADIO_QUEUE_LENGTH,
	volume: 1,
	playbackRate: 1,
	repeatMode: 'list',
	defaultScene: 'all',
	defaultSource: 'all',
	themeMode: 'aurora-dark',
	accentPreset: 'cover',
	podcastAutoResume: true,
	podcastMinDurationSec: 600,
	closeToTray: true,
	shortcuts: { ...DEFAULT_SHORTCUTS },
}

const DEFAULT_OVERLAY: OverlayConfig = {
	locked: false,
	fontSize: 28,
	opacity: 1,
	showTranslation: true,
}

export interface LyricOverride {
	offsetMs?: number
	lyrics?: {
		rawOriginal: string
		rawTranslated?: string
		rawRomanized?: string
		source: LyricSource
		keywordUsed: string
	}
}

export interface OverlayPreferences {
	config: OverlayConfig
	bounds?: Rectangle
}

interface HistoryEntry {
	track: UnifiedTrack
	playedAt: number
}

export interface DesktopBackupData {
	settings: DesktopSettings
	rawSettings?: Partial<DesktopSettings>
	playlists: LocalPlaylist[]
	history: HistoryEntry[]
	radioSeeds: Record<string, number>
	lyricOverrides: Record<string, LyricOverride>
	overlay: OverlayPreferences
	playEvents: PlayHistoryEntry[]
	resumePositions: ResumePosition[]
}

const HISTORY_LIMIT = 80
const PLAY_EVENT_LIMIT = 5000

export interface WbiKeys {
	imgKey: string
	subKey: string
}

export interface CacheData {
	wbi?: { expiresAt: number; value: WbiKeys }
	weeklyRank?: { expiresAt: number; value: WeeklyVocalRankResult }
}

function prepareDirectory(dir: string) {
	mkdirSync(dir, { recursive: true })
	rmSync(mkdtempSync(join(dir, '.write-')), { recursive: true })

	return dir
}

export function resolveDataDirectory() {
	if (!app.isPackaged) return prepareDirectory(join(app.getAppPath(), 'data'))

	try {
		return prepareDirectory(join(dirname(app.getPath('exe')), 'data'))
	} catch (error) {
		if (
			process.platform === 'win32' ||
			!(
				error instanceof Error &&
				'code' in error &&
				(error.code === 'EACCES' ||
					error.code === 'EPERM' ||
					error.code === 'EROFS')
			)
		)
			throw error

		return prepareDirectory(app.getPath('userData'))
	}
}

export function readOptionalFile(file: string): Buffer | undefined {
	try {
		return readFileSync(file)
	} catch (error) {
		if (error instanceof Error && 'code' in error && error.code === 'ENOENT')
			return undefined

		throw error
	}
}

export function writeAtomic(file: string, data: string | Buffer) {
	const temporary = `${file}.${randomUUID()}.tmp`

	try {
		writeFileSync(temporary, data, { mode: 0o600, flag: 'wx' })
		renameSync(temporary, file)
	} finally {
		rmSync(temporary, { force: true })
	}
}

class JsonFile<T> {
	constructor(
		readonly path: string,
		private readonly initial: T,
	) {}

	read(): T {
		const data = readOptionalFile(this.path)

		// SAFETY: This path is paired with write(), which serializes values of T.
		return data ? (JSON.parse(data.toString('utf8')) as T) : this.initial
	}

	write(data: T) {
		writeAtomic(this.path, JSON.stringify(data))
	}
}

function mergeShortcutSettings(
	input: Partial<DesktopSettings>['shortcuts'],
): DesktopSettings['shortcuts'] {
	if (Object.prototype.toString.call(input) !== '[object Object]')
		return { ...DEFAULT_SETTINGS.shortcuts }

	return { ...DEFAULT_SETTINGS.shortcuts, ...input }
}

function hasInvalidSettingValues(settings: DesktopSettings) {
	return (
		normalizeRadioQueueLength(settings.radioQueueLength) !==
			settings.radioQueueLength ||
		!Number.isFinite(settings.volume) ||
		settings.volume < 0 ||
		settings.volume > 1 ||
		!Number.isFinite(settings.playbackRate) ||
		settings.playbackRate <= 0 ||
		!['list', 'one', 'shuffle'].includes(settings.repeatMode) ||
		!['all', 'vocaloid_cn', 'vocaloid_jp', 'anime'].includes(
			settings.defaultScene,
		) ||
		!['all', 'bilibili', 'youtube'].includes(settings.defaultSource) ||
		!['aurora-dark', 'midnight-oled', 'mist-light'].includes(
			settings.themeMode,
		) ||
		!['cover', 'miku', 'tianyi', 'teto', 'stardust', 'kafu'].includes(
			settings.accentPreset,
		) ||
		![true, false].includes(settings.podcastAutoResume) ||
		![true, false].includes(settings.closeToTray) ||
		!Number.isFinite(settings.podcastMinDurationSec) ||
		settings.podcastMinDurationSec < 0
	)
}

export function validateSettings(input: Partial<DesktopSettings>) {
	const shortcuts = mergeShortcutSettings(input.shortcuts)
	const settings: DesktopSettings = { ...DEFAULT_SETTINGS, ...input, shortcuts }

	if (
		hasInvalidSettingValues(settings) ||
		CUSTOMIZABLE_SHORTCUT_ACTIONS.some(
			(action) => !isValidShortcutCombo(settings.shortcuts[action]),
		) ||
		hasDuplicateShortcuts(settings.shortcuts)
	)
		throw new TypeError('Invalid desktop settings')

	return settings
}

function plainShortcuts(
	shortcuts: Partial<DesktopSettings>['shortcuts'],
): Partial<DesktopSettings['shortcuts']> | undefined {
	return Object.prototype.toString.call(shortcuts) === '[object Object]'
		? shortcuts
		: undefined
}

export function validateBackupSettings(
	input: Partial<DesktopSettings>,
): DesktopSettings {
	if (
		input.shortcuts !== undefined &&
		Object.prototype.toString.call(input.shortcuts) !== '[object Object]'
	)
		throw new TypeError('Invalid desktop settings')

	const explicit = plainShortcuts(input.shortcuts)
	const overrides: Partial<DesktopSettings['shortcuts']> = {}
	const claimed = new Set<string>()

	for (const action of CUSTOMIZABLE_SHORTCUT_ACTIONS) {
		const combo = explicit?.[action]

		if (combo === undefined) continue

		if (!isValidShortcutCombo(combo) || claimed.has(combo))
			throw new TypeError('Invalid desktop settings')

		claimed.add(combo)
		overrides[action] = combo
	}

	// 备份可能只包含部分快捷键覆盖值，交给 resolveShortcutBindings 与默认值确定性合并
	const shortcuts = resolveShortcutBindings(overrides)
	const settings: DesktopSettings = { ...DEFAULT_SETTINGS, ...input, shortcuts }

	if (hasInvalidSettingValues(settings))
		throw new TypeError('Invalid desktop settings')

	return settings
}

function preferDefined<T>(local: T | undefined, incoming: T): T {
	return local === undefined ? incoming : local
}

function mergeShortcutOverrides(
	local: Partial<DesktopSettings>['shortcuts'],
	incoming: DesktopSettings['shortcuts'],
	incomingRaw: Partial<DesktopSettings>['shortcuts'],
): DesktopSettings['shortcuts'] {
	const localShortcuts = plainShortcuts(local)
	const incomingRawShortcuts = plainShortcuts(incomingRaw)
	const incomingShortcuts = plainShortcuts(incoming)
	const overrides: Partial<DesktopSettings['shortcuts']> = {}

	for (const action of CUSTOMIZABLE_SHORTCUT_ACTIONS) {
		// 优先级：本地显式覆盖 > 导入备份的显式覆盖 > 导入解析后的绑定 > 默认值
		const candidates = [
			localShortcuts?.[action],
			incomingRawShortcuts?.[action],
			incomingShortcuts?.[action],
		]

		overrides[action] =
			candidates.find(
				(combo) => combo !== undefined && isValidShortcutCombo(combo),
			) ?? DEFAULT_SHORTCUTS[action]
	}

	// 本地与导入的快捷键可能互相冲突，交给 resolveShortcutBindings 确定性消解
	return resolveShortcutBindings(overrides)
}

export function mergeDesktopSettings(
	localRaw: Partial<DesktopSettings> | undefined,
	incoming: DesktopSettings,
	incomingRaw?: Partial<DesktopSettings>,
): DesktopSettings {
	if (
		!localRaw ||
		Object.prototype.toString.call(localRaw) !== '[object Object]'
	)
		return validateSettings(incoming)

	const merged: DesktopSettings = {
		...incoming,
		radioQueueLength: preferDefined(
			localRaw.radioQueueLength,
			incoming.radioQueueLength,
		),
		volume: preferDefined(localRaw.volume, incoming.volume),
		playbackRate: preferDefined(localRaw.playbackRate, incoming.playbackRate),
		repeatMode: preferDefined(localRaw.repeatMode, incoming.repeatMode),
		defaultScene: preferDefined(localRaw.defaultScene, incoming.defaultScene),
		defaultSource: preferDefined(
			localRaw.defaultSource,
			incoming.defaultSource,
		),
		themeMode: preferDefined(localRaw.themeMode, incoming.themeMode),
		accentPreset: preferDefined(localRaw.accentPreset, incoming.accentPreset),
		podcastAutoResume: preferDefined(
			localRaw.podcastAutoResume,
			incoming.podcastAutoResume,
		),
		podcastMinDurationSec: preferDefined(
			localRaw.podcastMinDurationSec,
			incoming.podcastMinDurationSec,
		),
		closeToTray: preferDefined(localRaw.closeToTray, incoming.closeToTray),
		shortcuts: mergeShortcutOverrides(
			localRaw.shortcuts,
			incoming.shortcuts,
			incomingRaw?.shortcuts,
		),
	}

	return validateSettings(merged)
}

function mergeLatest<T>(
	local: T[],
	incoming: T[],
	identify: (item: T) => string,
	timestamp: (item: T) => number,
) {
	const items = new Map(local.map((item) => [identify(item), item]))

	for (const item of incoming) {
		const key = identify(item)
		const previous = items.get(key)

		if (!previous || timestamp(item) > timestamp(previous)) items.set(key, item)
	}

	return [...items.values()]
}

function writeBackupFiles(files: [file: string, data: string][]) {
	const originals = files.map(([file]) => readOptionalFile(file))
	const undo: (() => void)[] = []

	try {
		for (const [index, [file, data]] of files.entries()) {
			writeAtomic(file, data)
			const original = originals[index]
			undo.push(() => {
				if (original) writeAtomic(file, original)
				else rmSync(file, { force: true })
			})
		}
	} catch (error) {
		const failures = [error]

		for (let index = undo.length - 1; index >= 0; index--) {
			try {
				undo[index]()
			} catch (failure) {
				failures.push(failure)
			}
		}

		if (failures.length > 1)
			throw new AggregateError(failures, 'Backup restore rollback failed', {
				cause: error,
			})
		throw error
	}
}

export class DesktopStorage {
	private readonly settings: JsonFile<DesktopSettings>
	private readonly history: JsonFile<HistoryEntry[]>
	private readonly playEvents: JsonFile<PlayHistoryEntry[]>
	private readonly resumePositions: JsonFile<ResumePosition[]>
	private readonly seeds: JsonFile<Record<string, number>>
	private readonly cache: JsonFile<CacheData>
	private readonly playlists: JsonFile<LocalPlaylist[]>
	private readonly lyricOverrides: JsonFile<Record<string, LyricOverride>>
	private readonly overlay: JsonFile<OverlayPreferences>
	private readonly mainWindow: JsonFile<MainWindowState>

	constructor(readonly dataDir: string) {
		const dir = dataDir
		this.settings = new JsonFile(join(dir, 'settings.json'), DEFAULT_SETTINGS)
		this.history = new JsonFile(join(dir, 'history.json'), [])
		this.playEvents = new JsonFile(join(dir, 'play-events.json'), [])
		this.resumePositions = new JsonFile(join(dir, 'resume-positions.json'), [])
		this.seeds = new JsonFile(join(dir, 'radio-seeds.json'), {})
		this.cache = new JsonFile(join(dir, 'cache.json'), {})
		this.playlists = new JsonFile(join(dir, 'playlists.json'), [])
		this.lyricOverrides = new JsonFile(join(dir, 'lyrics-overrides.json'), {})
		this.overlay = new JsonFile(join(dir, 'lyrics-overlay.json'), {
			config: DEFAULT_OVERLAY,
		})
		this.mainWindow = new JsonFile<MainWindowState>(
			join(dir, 'main-window.json'),
			{ maximized: false },
		)
	}

	getSettings() {
		return validateSettings(this.settings.read())
	}

	updateSettings(patch: Partial<DesktopSettings>) {
		const settings = validateSettings({ ...this.getSettings(), ...patch })
		this.settings.write(settings)

		return settings
	}

	getPlaylists() {
		return this.playlists.read()
	}

	setPlaylists(playlists: LocalPlaylist[]) {
		this.playlists.write(playlists)
	}

	getLyricOverride(uniqueKey: string) {
		const entries = this.lyricOverrides.read()

		return Object.hasOwn(entries, uniqueKey) ? entries[uniqueKey] : undefined
	}

	setLyricOverride(uniqueKey: string, entry: LyricOverride | null) {
		const entries = { ...this.lyricOverrides.read() }

		if (entry) this.lyricOverrides.write({ ...entries, [uniqueKey]: entry })
		else if (Object.hasOwn(entries, uniqueKey)) {
			delete entries[uniqueKey]
			this.lyricOverrides.write(entries)
		}
	}

	getOverlayPreferences() {
		const preferences = this.overlay.read()

		return {
			bounds: preferences.bounds,
			config: { ...DEFAULT_OVERLAY, ...preferences.config },
		}
	}

	updateOverlayPreferences(patch: Partial<OverlayPreferences>) {
		this.overlay.write({ ...this.getOverlayPreferences(), ...patch })
	}

	getMainWindowState(): MainWindowState {
		try {
			const { bounds, maximized } = this.mainWindow.read()

			return {
				bounds,
				maximized: [true, false].includes(maximized) && maximized,
			}
		} catch {
			return { maximized: false }
		}
	}

	setMainWindowState(state: MainWindowState) {
		this.mainWindow.write(state)
	}

	getHistory() {
		return this.history.read()
	}

	recordHistory(track: UnifiedTrack) {
		const recent = this.history
			.read()
			.filter(({ track: previous }) => previous.uniqueKey !== track.uniqueKey)

		this.history.write(
			[{ track, playedAt: Date.now() }, ...recent].slice(0, HISTORY_LIMIT),
		)
	}

	getPlayEvents() {
		return this.playEvents.read()
	}

	recordPlayDuration(track: UnifiedTrack, listenedSec: number) {
		if (!Number.isFinite(listenedSec) || listenedSec <= 0)
			throw new TypeError('Listened duration must be positive and finite')

		const event = { id: randomUUID(), track, listenedSec, playedAt: Date.now() }
		const recent = this.playEvents.read().slice(0, PLAY_EVENT_LIMIT - 1)
		this.playEvents.write([event, ...recent])
	}

	clearHistory() {
		writeBackupFiles([
			[this.history.path, '[]'],
			[this.playEvents.path, '[]'],
		])
	}

	listResumePositions() {
		return this.resumePositions.read()
	}

	getResumePosition(uniqueKey: string) {
		return (
			this.listResumePositions().find(
				(entry) => entry.uniqueKey === uniqueKey,
			) ?? null
		)
	}

	saveResumePosition(
		track: UnifiedTrack,
		positionSec: number,
		durationSec: number,
		isPodcast?: boolean,
	) {
		if (
			!Number.isFinite(positionSec) ||
			positionSec < 0 ||
			!Number.isFinite(durationSec) ||
			durationSec < 0 ||
			(isPodcast !== undefined && ![true, false].includes(isPodcast))
		)
			throw new TypeError('Invalid resume position')

		const { uniqueKey } = track

		if (durationSec > 0 && positionSec >= durationSec - 10) {
			this.clearResumePosition(uniqueKey)

			return
		}

		const recent = this.listResumePositions().filter(
			(entry) => entry.uniqueKey !== uniqueKey,
		)

		const entry = {
			uniqueKey,
			track,
			positionSec,
			durationSec,
			isPodcast:
				isPodcast ?? durationSec >= this.getSettings().podcastMinDurationSec,
			updatedAt: Date.now(),
		}

		this.resumePositions.write([entry, ...recent])
	}

	clearResumePosition(uniqueKey: string) {
		const entries = this.listResumePositions()
		const remaining = entries.filter((entry) => entry.uniqueKey !== uniqueKey)

		if (remaining.length < entries.length) this.resumePositions.write(remaining)
	}

	getBackupData(): DesktopBackupData {
		return {
			settings: this.getSettings(),
			playlists: this.playlists.read(),
			history: this.history.read(),
			radioSeeds: this.seeds.read(),
			lyricOverrides: this.lyricOverrides.read(),
			overlay: this.getOverlayPreferences(),
			playEvents: this.getPlayEvents(),
			resumePositions: this.listResumePositions(),
		}
	}

	restoreBackupData(incoming: DesktopBackupData, mode: BackupRestoreMode) {
		const data = mode === 'merge' ? this.mergeBackupData(incoming) : incoming

		const history = data.history
			.sort((a, b) => b.playedAt - a.playedAt)
			.slice(0, HISTORY_LIMIT)

		const playEvents = data.playEvents
			.sort((a, b) => b.playedAt - a.playedAt)
			.slice(0, PLAY_EVENT_LIMIT)

		const resumePositions = data.resumePositions.sort(
			(a, b) => b.updatedAt - a.updatedAt,
		)

		writeBackupFiles([
			[this.settings.path, JSON.stringify(data.settings)],
			[this.playlists.path, JSON.stringify(data.playlists)],
			[this.history.path, JSON.stringify(history)],
			[this.seeds.path, JSON.stringify(data.radioSeeds)],
			[this.lyricOverrides.path, JSON.stringify(data.lyricOverrides)],
			[this.overlay.path, JSON.stringify(data.overlay)],
			[this.playEvents.path, JSON.stringify(playEvents)],
			[this.resumePositions.path, JSON.stringify(resumePositions)],
		])

		return {
			playlists: data.playlists.length,
			lyricOverrides: Object.keys(data.lyricOverrides).length,
			playEvents: playEvents.length,
			resumePositions: resumePositions.length,
			bilibiliAccountSynced: false,
			youtubeAccountSynced: false,
		}
	}

	private mergeBackupData(incoming: DesktopBackupData): DesktopBackupData {
		const local = this.getBackupData()
		const localSettingsFile = readOptionalFile(this.settings.path)
		let settings: DesktopSettings

		if (localSettingsFile) {
			// SAFETY: settings.json 只由本应用写入；旧版文件可能缺字段，逐项交由 mergeDesktopSettings 与 validateSettings 校验
			const localRaw = JSON.parse(
				localSettingsFile.toString('utf8'),
			) as Partial<DesktopSettings>

			settings = mergeDesktopSettings(
				localRaw,
				incoming.settings,
				incoming.rawSettings,
			)
		} else {
			settings = validateSettings(incoming.settings)
		}

		return {
			settings,
			playlists: mergeLatest(
				local.playlists,
				incoming.playlists,
				(item) => item.id,
				(item) => item.updatedAt,
			),
			history: mergeLatest(
				local.history,
				incoming.history,
				(item) => item.track.uniqueKey,
				(item) => item.playedAt,
			),
			radioSeeds: { ...incoming.radioSeeds, ...local.radioSeeds },
			lyricOverrides: { ...incoming.lyricOverrides, ...local.lyricOverrides },
			overlay: readOptionalFile(this.overlay.path)
				? local.overlay
				: incoming.overlay,
			playEvents: mergeLatest(
				local.playEvents,
				incoming.playEvents,
				(item) => item.id,
				(item) => item.playedAt,
			),
			resumePositions: mergeLatest(
				local.resumePositions,
				incoming.resumePositions,
				(item) => item.uniqueKey,
				(item) => item.updatedAt,
			),
		}
	}

	getRadioSeeds() {
		return this.seeds.read()
	}

	setRadioSeeds(seeds: Record<string, number>) {
		this.seeds.write(seeds)
	}

	getCache() {
		return this.cache.read()
	}

	updateCache(patch: Partial<CacheData>) {
		this.cache.write({ ...this.cache.read(), ...patch })
	}
}
