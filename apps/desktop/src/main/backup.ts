import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { normalizeRadioQueueLength, type UnifiedTrack } from '@bbplayer/vv-core'
import { dialog, type BrowserWindow } from 'electron'

import type {
	BackupRestoreMode,
	DesktopSettings,
	LocalPlaylist,
	PlayHistoryEntry,
	ResumePosition,
} from '../shared/ipc'

import type { DesktopAuth } from './auth'
import {
	readOptionalFile,
	validateBackupSettings,
	writeAtomic,
	type DesktopBackupData,
	type DesktopStorage,
	type LyricOverride,
	type OverlayPreferences,
} from './storage'
import { MAX_ZIP_BYTES, readZip, writeZip } from './zipArchive'

interface BackupManifest {
	version: 2
	exportedAt: string
	app: 'vvplayer-desktop'
	desktopData: DesktopBackupData
	bilibiliCookie?: string
	youtubeAccount?: MobileYouTubeAccount
}

interface MobileYouTubeAccount {
	cookie: string
	sapisid?: string
	accountName?: string
	channelHandle?: string
	avatarUrl?: string
	email?: string
	rawSessionJson?: string
}

interface MobileTrackRow {
	title: string
	source: 'bilibili' | 'youtube'
	artist_name: string | null
	artist_remote_id: string | null
	artist_avatar_url: string | null
	cover_url: string | null
	duration: number | null
	youtube_video_id: string | null
	bvid: string | null
	cid: number | null
	is_multi_page: number | null
}

interface MobilePlaylistRow {
	id: number
	title: string
	description: string | null
	created_at: number
	updated_at: number
}

interface MobileHistoryRow extends MobileTrackRow {
	history_id: number
	start_time: number
	duration_played: number
}

type JsonValue =
	| string
	| number
	| boolean
	| null
	| JsonValue[]
	| { [key: string]: JsonValue }

interface MobileManifest {
	version: 2
	mmkv?: { 'app-storage'?: string }
	youtubeAccount?: MobileYouTubeAccount
}

interface MobileSettings {
	defaultScene?: DesktopSettings['defaultScene']
	radioQueueLength?: DesktopSettings['radioQueueLength']
	accentPreset?: DesktopSettings['accentPreset']
}

interface MobileAppState {
	bilibiliCookie?: Record<string, string> | null
	settings?: MobileSettings
}

const ACCENT_PRESETS = [
	'cover',
	'miku',
	'tianyi',
	'teto',
	'stardust',
	'kafu',
] as const

const BACKUP_FILTERS = [
	{ name: 'VVPlayer Backup', extensions: ['vvplayer', 'bbplayer'] },
]

function checkData(condition: boolean, field: string) {
	if (!condition) throw new TypeError(`Invalid backup field: ${field}`)
}

function isRecord<T>(value: T): value is NonNullable<T> {
	return Object.prototype.toString.call(value) === '[object Object]'
}

function isObject(value: JsonValue): value is { [key: string]: JsonValue } {
	return Object.prototype.toString.call(value) === '[object Object]'
}

function mobileYouTubeAccount(
	value: JsonValue | undefined,
): MobileYouTubeAccount | undefined {
	if (!value || !isObject(value) || !isJsonText(value.cookie)) return undefined
	const account: MobileYouTubeAccount = { cookie: value.cookie }

	if (isJsonText(value.sapisid)) account.sapisid = value.sapisid

	if (isJsonText(value.accountName)) account.accountName = value.accountName

	if (isJsonText(value.channelHandle))
		account.channelHandle = value.channelHandle

	if (isJsonText(value.avatarUrl)) account.avatarUrl = value.avatarUrl

	if (isJsonText(value.email)) account.email = value.email

	if (isJsonText(value.rawSessionJson))
		account.rawSessionJson = value.rawSessionJson

	return account
}

function isSqliteText(
	value: import('node:sqlite').SQLOutputValue,
): value is string {
	return JSON.stringify(value)?.startsWith('"') ?? false
}

function isSqliteNumber(
	value: import('node:sqlite').SQLOutputValue,
): value is number {
	const serialized = JSON.stringify(value)

	return (
		serialized !== undefined &&
		/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(serialized)
	)
}

function isJsonText(value: JsonValue): value is string {
	return JSON.stringify(value)?.startsWith('"') ?? false
}

function isJsonNumber(value: JsonValue): value is number {
	const serialized = JSON.stringify(value)

	return (
		serialized !== undefined &&
		/^-?\d+(\.\d+)?([eE][+-]?\d+)?$/.test(serialized)
	)
}

function mobileManifest(value: JsonValue): MobileManifest | null {
	if (!isObject(value) || value.version !== 2) return null
	const result: MobileManifest = { version: 2 }
	const youtubeAccount = mobileYouTubeAccount(value.youtubeAccount)

	if (youtubeAccount) result.youtubeAccount = youtubeAccount

	const mmkv = value.mmkv

	if (!isObject(mmkv)) return result
	const appStorage = mmkv['app-storage']

	if (appStorage === undefined) return result

	if (!isJsonText(appStorage)) return null

	result.mmkv = { 'app-storage': appStorage }

	return result
}

function mobileAppState(raw: string | undefined): MobileAppState | null {
	if (!raw) return null
	// SAFETY: JSON.parse validates syntax. The recursive JSON value type models its runtime result.
	const parsed = JSON.parse(raw) as JsonValue

	if (!isObject(parsed)) return null
	const state: MobileAppState = {}
	const persisted = isObject(parsed.state) ? parsed.state : parsed
	const settings = persisted.settings

	if (isObject(settings)) {
		const radioQueueLength = settings.radioQueueLength

		const accentPreset =
			settings.accentPreset === 'system' ? 'cover' : settings.accentPreset

		const scene =
			settings.defaultVVScene === 'cn_vocaloid'
				? 'vocaloid_cn'
				: settings.defaultVVScene === 'jp_vocaloid'
					? 'vocaloid_jp'
					: settings.defaultVVScene

		if (
			isJsonNumber(radioQueueLength) &&
			normalizeRadioQueueLength(radioQueueLength) === radioQueueLength
		)
			state.settings = { radioQueueLength }

		if (
			scene === 'all' ||
			scene === 'vocaloid_cn' ||
			scene === 'vocaloid_jp' ||
			scene === 'anime'
		)
			state.settings = { ...state.settings, defaultScene: scene }

		if (isJsonText(accentPreset)) {
			const validPreset = ACCENT_PRESETS.find(
				(preset) => preset === accentPreset,
			)

			if (validPreset)
				state.settings = { ...state.settings, accentPreset: validPreset }
		}
	}

	const cookie = persisted.bilibiliCookie

	if (isObject(cookie)) {
		const cookieValues: Record<string, string> = {}
		let validCookie = true

		for (const [name, value] of Object.entries(cookie)) {
			if (!isJsonText(value)) {
				validCookie = false
				break
			}

			cookieValues[name] = value
		}

		if (validCookie) state.bilibiliCookie = cookieValues
	}

	return state
}

function mobileTrackRow(
	row: Record<string, import('node:sqlite').SQLOutputValue>,
): MobileTrackRow | null {
	const title = row.title
	const source = row.source
	const artistName = row.artist_name
	const artistRemoteId = row.artist_remote_id
	const artistAvatarUrl = row.artist_avatar_url
	const coverUrl = row.cover_url
	const duration = row.duration
	const youtubeVideoId = row.youtube_video_id
	const bvid = row.bvid
	const cid = row.cid
	const isMultiPage = row.is_multi_page

	if (
		!isSqliteText(title) ||
		(source !== 'bilibili' && source !== 'youtube') ||
		!(artistName === null || isSqliteText(artistName)) ||
		!(artistRemoteId === null || isSqliteText(artistRemoteId)) ||
		!(artistAvatarUrl === null || isSqliteText(artistAvatarUrl)) ||
		!(coverUrl === null || isSqliteText(coverUrl)) ||
		!(duration === null || isSqliteNumber(duration)) ||
		!(youtubeVideoId === null || isSqliteText(youtubeVideoId)) ||
		!(bvid === null || isSqliteText(bvid)) ||
		!(cid === null || isSqliteNumber(cid)) ||
		!(isMultiPage === null || isSqliteNumber(isMultiPage))
	)
		return null

	return {
		title,
		source,
		artist_name: artistName,
		artist_remote_id: artistRemoteId,
		artist_avatar_url: artistAvatarUrl,
		cover_url: coverUrl,
		duration,
		youtube_video_id: youtubeVideoId,
		bvid,
		cid,
		is_multi_page: isMultiPage,
	}
}

function mobilePlaylistRow(
	row: Record<string, import('node:sqlite').SQLOutputValue>,
): MobilePlaylistRow | null {
	const id = row.id
	const title = row.title
	const description = row.description
	const createdAt = row.created_at
	const updatedAt = row.updated_at

	if (
		!isSqliteNumber(id) ||
		!isSqliteText(title) ||
		!(description === null || isSqliteText(description)) ||
		!isSqliteNumber(createdAt) ||
		!isSqliteNumber(updatedAt)
	)
		return null

	return {
		id,
		title,
		description,
		created_at: createdAt,
		updated_at: updatedAt,
	}
}

function mobileTrackId(
	row: Record<string, import('node:sqlite').SQLOutputValue>,
) {
	const trackId = row.track_id

	return isSqliteNumber(trackId) ? trackId : null
}

function mobileHistoryRow(
	row: Record<string, import('node:sqlite').SQLOutputValue>,
): MobileHistoryRow | null {
	const track = mobileTrackRow(row)
	const historyId = row.history_id
	const startTime = row.start_time
	const durationPlayed = row.duration_played

	if (
		!track ||
		!isSqliteNumber(historyId) ||
		!isSqliteNumber(startTime) ||
		!isSqliteNumber(durationPlayed)
	)
		return null

	return {
		...track,
		history_id: historyId,
		start_time: startTime,
		duration_played: durationPlayed,
	}
}

function mobileTrack(row: MobileTrackRow): UnifiedTrack | null {
	let uniqueKey: string
	let sourceId: string

	if (row.source === 'bilibili') {
		if (!row.bvid) return null
		sourceId = row.bvid
		uniqueKey =
			row.is_multi_page && row.cid
				? `bilibili::${row.bvid}::${row.cid}`
				: `bilibili::${row.bvid}`
	} else {
		if (!row.youtube_video_id) return null
		sourceId = row.youtube_video_id
		uniqueKey = `youtube::${row.youtube_video_id}`
	}

	const track: UnifiedTrack = {
		uniqueKey,
		source: row.source,
		title: row.title,
		artistName: row.artist_name ?? '未知艺术家',
		artistId: row.artist_remote_id ?? undefined,
		artistAvatarUrl: row.artist_avatar_url,
		coverUrl: row.cover_url,
		duration: row.duration ?? 0,
		scene: 'other',
		score: 0,
		badges: [],
	}

	if (row.source === 'bilibili') {
		const bvid = sourceId
		track.bilibiliTrack = {
			uniqueKey,
			title: row.title,
			artist: row.artist_name
				? {
						name: row.artist_name,
						remoteId: row.artist_remote_id,
						avatarUrl: row.artist_avatar_url,
					}
				: null,
			coverUrl: row.cover_url,
			duration: row.duration ?? 0,
			bilibiliMetadata: {
				bvid,
				cid: row.cid,
				isMultiPage: Boolean(row.is_multi_page),
			},
		}
	} else {
		const videoId = sourceId
		track.youtubeSong = {
			videoId,
			title: row.title,
			artistName: row.artist_name ?? '未知艺术家',
			artistUrl: '',
			coverUrl: row.cover_url,
			duration: row.duration ?? 0,
			kind: 'song',
		}
	}

	return track
}

function isText(value: string | null | undefined) {
	return value === String(value)
}

function isNumber(value: number) {
	return Number.isFinite(value) && value >= 0
}

function isBoolean(value: boolean) {
	return [true, false].includes(value)
}

function validTrack(track: UnifiedTrack) {
	if (
		!isRecord(track) ||
		!isText(track.uniqueKey) ||
		!track.uniqueKey ||
		!['bilibili', 'youtube'].includes(track.source) ||
		!isText(track.title) ||
		!isText(track.artistName) ||
		!(track.coverUrl === null || isText(track.coverUrl)) ||
		!isNumber(track.duration) ||
		!Number.isFinite(track.score) ||
		!['vocaloid_cn', 'vocaloid_jp', 'anime', 'other'].includes(track.scene) ||
		!Array.isArray(track.badges) ||
		!track.badges.every(isText)
	)
		return false

	const { bilibiliTrack, youtubeSong } = track

	return (
		(bilibiliTrack === undefined ||
			(isRecord(bilibiliTrack) &&
				isRecord(bilibiliTrack.bilibiliMetadata) &&
				isText(bilibiliTrack.bilibiliMetadata.bvid))) &&
		(youtubeSong === undefined ||
			(isRecord(youtubeSong) && isText(youtubeSong.videoId)))
	)
}

function validPlaylist(playlist: LocalPlaylist) {
	return (
		isRecord(playlist) &&
		isText(playlist.id) &&
		isText(playlist.name) &&
		isText(playlist.description) &&
		isNumber(playlist.createdAt) &&
		isNumber(playlist.updatedAt) &&
		Array.isArray(playlist.tracks) &&
		playlist.tracks.every(validTrack)
	)
}

function validHistory(entry: Pick<PlayHistoryEntry, 'track' | 'playedAt'>) {
	return isRecord(entry) && isNumber(entry.playedAt) && validTrack(entry.track)
}

function validResume(entry: ResumePosition) {
	return (
		isRecord(entry) &&
		validTrack(entry.track) &&
		entry.uniqueKey === entry.track.uniqueKey &&
		isNumber(entry.positionSec) &&
		isNumber(entry.durationSec) &&
		isNumber(entry.updatedAt) &&
		isBoolean(entry.isPodcast) &&
		(entry.durationSec === 0 || entry.positionSec < entry.durationSec - 10)
	)
}

function validOverride(entry: LyricOverride) {
	if (
		!isRecord(entry) ||
		(entry.offsetMs !== undefined && !Number.isFinite(entry.offsetMs))
	)
		return false

	const { lyrics } = entry

	return (
		lyrics === undefined ||
		(isRecord(lyrics) &&
			isText(lyrics.rawOriginal) &&
			isText(lyrics.keywordUsed) &&
			(lyrics.rawTranslated === undefined || isText(lyrics.rawTranslated)) &&
			(lyrics.rawRomanized === undefined || isText(lyrics.rawRomanized)) &&
			['netease', 'qqmusic', 'kugou', 'youtube', 'custom'].includes(
				lyrics.source,
			))
	)
}

function validOverlay(overlay: OverlayPreferences) {
	if (!isRecord(overlay) || !isRecord(overlay.config)) return false

	const { config, bounds } = overlay

	return (
		isBoolean(config.locked) &&
		isNumber(config.fontSize) &&
		isNumber(config.opacity) &&
		isBoolean(config.showTranslation) &&
		(bounds === undefined ||
			(isRecord(bounds) &&
				Number.isFinite(bounds.x) &&
				Number.isFinite(bounds.y) &&
				isNumber(bounds.width) &&
				isNumber(bounds.height)))
	)
}

function decodeManifest(payload: Buffer) {
	// SAFETY: The manifest and imported fields are validated below before storage is updated.
	const manifest = JSON.parse(
		new TextDecoder('utf-8', { fatal: true }).decode(payload),
	) as BackupManifest

	checkData(isRecord(manifest), 'manifest')
	checkData(
		manifest.version === 2 && manifest.app === 'vvplayer-desktop',
		'version or app',
	)
	checkData(
		isText(manifest.exportedAt) &&
			Number.isFinite(Date.parse(manifest.exportedAt)),
		'exportedAt',
	)
	const data = manifest.desktopData
	checkData(isRecord(data), 'desktopData')
	checkData(isRecord(data.settings), 'settings')
	const settings = validateBackupSettings(data.settings)
	checkData(
		Array.isArray(data.playlists) && data.playlists.every(validPlaylist),
		'playlists',
	)
	checkData(
		Array.isArray(data.history) && data.history.every(validHistory),
		'history',
	)
	checkData(
		isRecord(data.radioSeeds) && Object.values(data.radioSeeds).every(isNumber),
		'radioSeeds',
	)
	checkData(
		isRecord(data.lyricOverrides) &&
			Object.values(data.lyricOverrides).every(validOverride),
		'lyricOverrides',
	)
	checkData(validOverlay(data.overlay), 'overlay')
	checkData(
		Array.isArray(data.playEvents) &&
			data.playEvents.every(
				(entry) =>
					validHistory(entry) &&
					isText(entry.id) &&
					Number.isFinite(entry.listenedSec) &&
					entry.listenedSec > 0,
			),
		'playEvents',
	)
	checkData(
		Array.isArray(data.resumePositions) &&
			data.resumePositions.every(validResume),
		'resumePositions',
	)

	return { ...data, settings, rawSettings: data.settings }
}

export function checkRestoreMode(mode: BackupRestoreMode) {
	if (mode !== 'merge' && mode !== 'overwrite')
		throw new TypeError('Invalid backup restore mode')
}

export function backupFileName(date = new Date()) {
	return `backup-${date.toISOString().replace(/[:.]/g, '-')}.vvplayer`
}

export class DesktopBackup {
	constructor(
		private readonly storage: Pick<
			DesktopStorage,
			'getBackupData' | 'restoreBackupData' | 'updateSettings'
		>,
		private readonly auth?: Pick<
			DesktopAuth,
			| 'importBilibiliCookie'
			| 'importYouTubeCookieOrJson'
			| 'exportCredentialsForBackup'
		>,
	) {}

	exportArchive() {
		const manifest: BackupManifest = {
			version: 2,
			exportedAt: new Date().toISOString(),
			app: 'vvplayer-desktop',
			desktopData: this.storage.getBackupData(),
			...this.auth?.exportCredentialsForBackup(),
		}

		return writeZip(
			new Map([['manifest.json', Buffer.from(JSON.stringify(manifest))]]),
		)
	}

	async restoreArchive(archive: Buffer, mode: BackupRestoreMode) {
		checkRestoreMode(mode)
		const entries = readZip(archive)
		const manifest = entries.get('manifest.json')

		if (!manifest) throw new Error('Backup is missing manifest.json')
		// SAFETY: JSON.parse validates syntax. The recursive JSON value type models its runtime result.
		const decoded = JSON.parse(manifest.toString('utf8')) as JsonValue

		if (isObject(decoded) && decoded.desktopData !== undefined) {
			const data = decodeManifest(manifest)
			const summary = this.storage.restoreBackupData(data, mode)
			const bilibiliAccountSynced = await this.importDesktopBilibili(decoded)

			const youtubeAccountSynced = await this.importYouTubeAccount(
				mobileYouTubeAccount(decoded.youtubeAccount),
			)

			return { ...summary, bilibiliAccountSynced, youtubeAccountSynced }
		}

		const database = entries.get('database.db')
		const mobileBackup = mobileManifest(decoded)

		if (!mobileBackup || !database) throw new Error('Unsupported backup format')

		return this.restoreMobileArchive(database, mobileBackup, mode)
	}

	private async restoreMobileArchive(
		database: Buffer,
		manifest: MobileManifest,
		mode: BackupRestoreMode,
	) {
		const directory = mkdtempSync(join(tmpdir(), 'bbplayer-mobile-'))
		const databasePath = join(directory, 'database.db')
		let db: import('node:sqlite').DatabaseSync | undefined

		try {
			writeFileSync(databasePath, database)
			const { DatabaseSync } = await import('node:sqlite')
			db = new DatabaseSync(databasePath, { readOnly: true })

			const readTracks = db.prepare(`
				SELECT tracks.title, tracks.source, tracks.cover_url, tracks.duration,
					tracks.youtube_video_id, artists.name AS artist_name,
					artists.remote_id AS artist_remote_id,
					artists.avatar_url AS artist_avatar_url,
					bilibili_metadata.bvid, bilibili_metadata.cid,
					bilibili_metadata.is_multi_page
				FROM tracks
				LEFT JOIN artists ON artists.id = tracks.artist_id
				LEFT JOIN bilibili_metadata ON bilibili_metadata.track_id = tracks.id
				WHERE tracks.id = ?
			`)

			const playlists = db
				.prepare(`
				SELECT id, title, description, created_at, updated_at
				FROM playlists WHERE type = 'local' ORDER BY id
			`)
				.all()
				.map(mobilePlaylistRow)

			const playlistTracks = db.prepare(`
				SELECT track_id FROM playlist_tracks
				WHERE playlist_id = ? ORDER BY sort_key
			`)

			const localPlaylists = playlists.flatMap((playlist) => {
				if (!playlist) return []

				const tracks = playlistTracks.all(playlist.id).flatMap((row) => {
					const trackId = mobileTrackId(row)

					if (trackId === null) return []
					const rawTrack = readTracks.get(trackId)

					if (!rawTrack) return []
					const rowTrack = mobileTrackRow(rawTrack)
					const track = rowTrack ? mobileTrack(rowTrack) : null

					return track ? [track] : []
				})

				return [
					{
						id: `mobile:${playlist.id}`,
						name: playlist.title,
						description: playlist.description ?? '',
						createdAt: playlist.created_at,
						updatedAt: playlist.updated_at,
						tracks,
					},
				]
			})

			const historyRows = db
				.prepare(`
				SELECT tracks.title, tracks.source, tracks.cover_url, tracks.duration,
					tracks.youtube_video_id, artists.name AS artist_name,
					artists.remote_id AS artist_remote_id,
					artists.avatar_url AS artist_avatar_url,
					bilibili_metadata.bvid, bilibili_metadata.cid,
					bilibili_metadata.is_multi_page, play_history.start_time,
					play_history.duration_played, play_history.id AS history_id
				FROM play_history
			JOIN tracks ON tracks.id = play_history.track_id
			LEFT JOIN artists ON artists.id = tracks.artist_id
			LEFT JOIN bilibili_metadata ON bilibili_metadata.track_id = tracks.id
			ORDER BY play_history.start_time DESC
			`)
				.all()
				.map(mobileHistoryRow)
				.filter((row): row is MobileHistoryRow => row !== null)

			const history = historyRows.flatMap((row) => {
				const track = mobileTrack(row)

				return track ? [{ track, playedAt: row.start_time }] : []
			})

			const playEvents = historyRows.flatMap((row) => {
				const track = mobileTrack(row)

				if (!track || !row.duration_played) return []

				return [
					{
						id: `mobile:${row.history_id}`,
						track,
						playedAt: row.start_time,
						listenedSec: row.duration_played,
					},
				]
			})

			const appStorage = mobileAppState(manifest.mmkv?.['app-storage'])
			const current = this.storage.getBackupData()

			const data: DesktopBackupData = {
				...current,
				playlists: localPlaylists,
				history,
				playEvents,
			}

			const summary = this.storage.restoreBackupData(data, mode)

			if (appStorage?.settings) this.storage.updateSettings(appStorage.settings)

			const bilibiliAccountSynced = await this.importMobileCookie(appStorage)

			const youtubeAccountSynced = await this.importYouTubeAccount(
				manifest.youtubeAccount,
			)

			return {
				...summary,
				tracks: new Set(
					localPlaylists.flatMap(({ tracks }) =>
						tracks.map(({ uniqueKey }) => uniqueKey),
					),
				).size,
				mobileBackup: true,
				bilibiliAccountSynced,
				youtubeAccountSynced,
			}
		} finally {
			try {
				db?.close()
			} finally {
				rmSync(directory, { recursive: true, force: true })
			}
		}
	}

	private async importDesktopBilibili(value: { [key: string]: JsonValue }) {
		if (!isJsonText(value.bilibiliCookie) || !this.auth) return false

		try {
			await this.auth.importBilibiliCookie(value.bilibiliCookie)

			return true
		} catch {
			return false
		}
	}

	private async importYouTubeAccount(account?: MobileYouTubeAccount) {
		if (!this.auth?.importYouTubeCookieOrJson || !account) return false
		const input = account.rawSessionJson || JSON.stringify(account)

		try {
			await this.auth.importYouTubeCookieOrJson(input)

			return true
		} catch {
			return false
		}
	}

	private async importMobileCookie(state: MobileAppState | null) {
		if (!this.auth || !state?.bilibiliCookie) return false
		const cookies = state.bilibiliCookie

		if (!cookies.SESSDATA || !cookies.bili_jct) return false

		const header = Object.entries(cookies)
			.map(([name, value]) => `${name}=${value}`)
			.join('; ')

		try {
			await this.auth.importBilibiliCookie(header)

			return true
		} catch {
			return false
		}
	}

	async exportLocal(window: BrowserWindow) {
		const { canceled, filePath } = await dialog.showSaveDialog(window, {
			defaultPath: backupFileName(),
			filters: BACKUP_FILTERS,
		})

		if (canceled || !filePath) return { saved: false }
		const archive = this.exportArchive()
		writeAtomic(filePath, archive)

		return { saved: true, filePath, sizeBytes: archive.length }
	}

	async importLocal(window: BrowserWindow, mode: BackupRestoreMode) {
		checkRestoreMode(mode)

		const { canceled, filePaths } = await dialog.showOpenDialog(window, {
			properties: ['openFile'],
			filters: BACKUP_FILTERS,
		})

		if (canceled) return { imported: false }
		const [filePath] = filePaths

		if (statSync(filePath).size > MAX_ZIP_BYTES)
			throw new Error('Backup size limit exceeded')
		const archive = readOptionalFile(filePath)

		if (!archive) throw new Error('Backup file no longer exists')

		return { imported: true, summary: await this.restoreArchive(archive, mode) }
	}
}
