import { type as arkType } from 'arktype'
import { generateKeyBetween } from 'fractional-indexing'

import { DESKTOP_BACKUP_QUEUE_LENGTHS } from '@/constants/radioQueueLength'
import {
	desktopBackupData,
	type DesktopBackupManifest,
	type DesktopBackupTrack,
	type DesktopLocalPlaylist,
	type DesktopHistoryItem,
} from '@/lib/backup/types'

type BindValue = string | number | null

export interface SyncSqliteDatabase {
	execSync(sql: string): void
	getFirstSync(sql: string, ...params: BindValue[]): { id: number } | null
	getAllSync(
		sql: string,
		...params: BindValue[]
	): { track_id: number; sort_key: string }[]
	runSync(sql: string, ...params: BindValue[]): void
}

export function parseCookieStringToMap(raw: string): Record<string, string> {
	const cookies = new Map<string, string>()

	for (const part of raw.split(';')) {
		const separator = part.indexOf('=')

		if (separator < 1 || /[\r\n]/.test(part)) continue
		const key = part.slice(0, separator).trim()
		const value = part.slice(separator + 1).trim()

		if (key && value) cookies.set(key, value)
	}

	return Object.fromEntries(cookies)
}

const storedApp = arkType({
	state: { 'settings?': 'Record<string, unknown>' },
	'version?': 'number',
})

const scenes = new Set(['all', 'vocaloid_cn', 'vocaloid_jp', 'anime'])
const presets = new Set(['miku', 'tianyi', 'teto', 'stardust', 'kafu'])

const desktopPreferences = arkType({
	desktopData: { settings: 'Record<string, unknown>' },
	'bilibiliCookie?': 'string',
	'youtubeAccount?': { cookie: 'string', 'rawSessionJson?': 'string' },
})

const invalidBackup = '桌面端备份文件格式无效'

export function mergeDesktopAppStorage(
	existingRaw: string | undefined,
	manifest: DesktopBackupManifest,
): string {
	if (!desktopPreferences.allows(manifest)) throw new Error(invalidBackup)

	const stored = storedApp.assert(
		existingRaw ? JSON.parse(existingRaw) : { state: {}, version: 6 },
	)

	const { state } = stored
	const settings = { ...state.settings }

	const { radioQueueLength, defaultScene, accentPreset } =
		manifest.desktopData.settings

	if (
		DESKTOP_BACKUP_QUEUE_LENGTHS.some((length) => length === radioQueueLength)
	)
		settings.radioQueueLength = radioQueueLength

	if (defaultScene && scenes.has(defaultScene))
		settings.defaultVVScene = defaultScene

	if (accentPreset === 'cover') settings.accentPreset = 'system'
	else if (accentPreset && presets.has(accentPreset))
		settings.accentPreset = accentPreset

	const merged = { ...state, settings }

	if (manifest.bilibiliCookie) {
		const cookie = parseCookieStringToMap(manifest.bilibiliCookie)

		if (Object.keys(cookie).length)
			Object.assign(merged, { bilibiliCookie: cookie })
	}

	return JSON.stringify({ ...stored, state: merged })
}

function upsertArtist(
	db: SyncSqliteDatabase,
	track: DesktopBackupTrack,
	timestamp: number,
) {
	const remoteId =
		track.source === 'bilibili'
			? track.bilibiliTrack.artist?.remoteId || track.artistId
			: track.youtubeSong.artistUrl ||
				track.artistId ||
				track.youtubeSong.artistChannelId

	const avatar =
		track.artistAvatarUrl ||
		(track.source === 'bilibili'
			? track.bilibiliTrack.artist?.avatarUrl
			: track.youtubeSong.artistAvatarUrl)

	const id = remoteId || `name:${track.artistName || 'unknown'}`

	// Reuse the primary key on conflict so a repeated import does not advance sqlite_sequence.
	const row = db.getFirstSync(
		`
		INSERT INTO artists (id, source, remote_id, name, avatar_url, created_at, updated_at)
		VALUES ((SELECT id FROM artists WHERE source = ? AND remote_id = ? AND source != 'local'),
			?, ?, ?, ?, ?, ?)
		ON CONFLICT(source, remote_id) WHERE source != 'local' DO UPDATE SET
			name = excluded.name, avatar_url = COALESCE(excluded.avatar_url, artists.avatar_url),
			updated_at = MAX(artists.updated_at, excluded.updated_at)
		RETURNING id`,
		track.source,
		id,
		track.source,
		id,
		track.artistName,
		avatar || null,
		timestamp,
		timestamp,
	)

	if (!row) throw new Error('无法恢复歌手')

	return row.id
}

function trackImporter(db: SyncSqliteDatabase, timestamp: number) {
	const ids = new Map<string, number>()

	return (track: DesktopBackupTrack) => {
		const metadata =
			track.source === 'bilibili' ? track.bilibiliTrack.bilibiliMetadata : null

		const videoId =
			track.source === 'youtube' ? track.youtubeSong.videoId : null

		const key = metadata
			? metadata.isMultiPage
				? `bilibili::${metadata.bvid}::${metadata.cid}`
				: `bilibili::${metadata.bvid}`
			: `youtube::${videoId}`

		const existing = ids.get(key)

		if (existing !== undefined) return existing
		const artistId = upsertArtist(db, track, timestamp)

		const row = db.getFirstSync(
			`
			INSERT INTO tracks (id, unique_key, source, title, artist_id, cover_url, duration,
				youtube_video_id, created_at, updated_at)
			VALUES ((SELECT id FROM tracks WHERE unique_key = ?), ?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(unique_key) DO UPDATE SET
				title = excluded.title, artist_id = excluded.artist_id,
				cover_url = COALESCE(excluded.cover_url, tracks.cover_url),
				duration = COALESCE(NULLIF(excluded.duration, 0), tracks.duration),
				youtube_video_id = excluded.youtube_video_id,
				updated_at = MAX(tracks.updated_at, excluded.updated_at)
			RETURNING id`,
			key,
			key,
			track.source,
			track.title,
			artistId,
			track.coverUrl || null,
			track.duration,
			videoId,
			timestamp,
			timestamp,
		)

		if (!row) throw new Error('无法恢复歌曲')

		if (metadata) {
			db.runSync(
				`
				INSERT INTO bilibili_metadata (track_id, bvid, cid, is_multi_page, video_is_valid)
				VALUES (?, ?, ?, ?, ?)
				ON CONFLICT(track_id) DO UPDATE SET bvid = excluded.bvid,
					cid = COALESCE(excluded.cid, bilibili_metadata.cid),
					is_multi_page = excluded.is_multi_page, video_is_valid = excluded.video_is_valid`,
				row.id,
				metadata.bvid,
				metadata.cid ?? null,
				Number(!!metadata.isMultiPage),
				Number(metadata.videoIsValid ?? true),
			)
		}

		ids.set(key, row.id)

		return row.id
	}
}

function mergePlaylist(
	db: SyncSqliteDatabase,
	playlist: DesktopLocalPlaylist,
	importTrack: (track: DesktopBackupTrack) => number,
) {
	const row =
		db.getFirstSync(
			"SELECT id FROM playlists WHERE type = 'local' AND title = ? ORDER BY id LIMIT 1",
			playlist.name,
		) ??
		db.getFirstSync(
			"INSERT INTO playlists (type, title, created_at, updated_at) VALUES ('local', ?, ?, ?) RETURNING id",
			playlist.name,
			playlist.createdAt,
			playlist.updatedAt,
		)

	if (!row) throw new Error('无法恢复歌单')

	const existing = db.getAllSync(
		'SELECT track_id, sort_key FROM playlist_tracks WHERE playlist_id = ? ORDER BY sort_key',
		row.id,
	)

	const members = new Set(existing.map(({ track_id }) => track_id))
	let lastSortKey = existing.at(-1)?.sort_key ?? null

	for (const track of playlist.tracks) {
		const id = importTrack(track)

		if (members.has(id)) continue
		lastSortKey = generateKeyBetween(lastSortKey, null)
		db.runSync(
			'INSERT INTO playlist_tracks (playlist_id, track_id, sort_key, created_at) VALUES (?, ?, ?, ?)',
			row.id,
			id,
			lastSortKey,
			playlist.updatedAt,
		)
		members.add(id)
	}

	db.runSync(
		`
		UPDATE playlists SET item_count = ?, description = ?,
			cover_url = COALESCE(?, cover_url), updated_at = MAX(updated_at, ?)
		WHERE id = ?`,
		members.size,
		playlist.description,
		playlist.tracks.find((track) => track.coverUrl)?.coverUrl ?? null,
		playlist.updatedAt,
		row.id,
	)
}

export function restoreDesktopManifestToSqlite(
	db: SyncSqliteDatabase,
	manifest: DesktopBackupManifest,
) {
	const data = manifest.desktopData
	const timestamp = Date.parse(manifest.exportedAt)

	if (!desktopBackupData.allows(data) || !Number.isFinite(timestamp))
		throw new Error(invalidBackup)

	db.execSync('BEGIN IMMEDIATE')

	try {
		const importTrack = trackImporter(db, timestamp)

		for (const playlist of data.playlists)
			mergePlaylist(db, playlist, importTrack)

		function addHistory(entry: DesktopHistoryItem, seconds: number) {
			const id = importTrack(entry.track)

			const completed =
				entry.track.duration > 0 && seconds >= entry.track.duration

			db.runSync(
				`INSERT INTO play_history (track_id, start_time, duration_played, completed, created_at)
				 SELECT ?, ?, ?, ?, ?
				 WHERE NOT EXISTS (SELECT 1 FROM play_history WHERE track_id = ? AND start_time = ?)`,
				id,
				entry.playedAt,
				seconds,
				Number(completed),
				entry.playedAt,
				id,
				entry.playedAt,
			)
		}

		// Insert measured durations first so a matching recent-history entry cannot mask them.
		for (const event of data.playEvents) addHistory(event, event.listenedSec)

		for (const item of data.history) addHistory(item, 0)

		db.execSync('COMMIT')
	} catch (error) {
		db.execSync('ROLLBACK')
		throw error
	}
}
