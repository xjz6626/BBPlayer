import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { DatabaseSync } from 'node:sqlite'
import test from 'node:test'

import { generateKeyBetween } from 'fractional-indexing'
import JSZip from 'jszip'

import { writeZip } from '../../../../../desktop/src/main/zipArchive.ts'
import { plain, tsModuleLoader } from '../../../test/loadTsModule.mjs'

const load = tsModuleLoader()
const { isDesktopBackupManifest } = load('lib/backup/types.ts')

const {
	mergeDesktopAppStorage,
	parseCookieStringToMap,
	restoreDesktopManifestToSqlite,
} = load('lib/backup/desktopImport.ts')

const migrations = new URL('../../../../drizzle/', import.meta.url)

function mobileDatabase(t) {
	// The earliest Drizzle migrations use SQLite's legacy double-quoted literals.
	const db = new DatabaseSync(':memory:', {
		enableDoubleQuotedStringLiterals: true,
	})

	t.after(() => db.close())

	for (const name of readdirSync(migrations).sort()) {
		if (name.endsWith('.sql'))
			db.exec(readFileSync(new URL(name, migrations), 'utf8'))
	}

	// sortKeysV2 drops the legacy column after the SQL migrations.
	db.exec('ALTER TABLE playlist_tracks DROP COLUMN "order"')
	db.exec('PRAGMA foreign_keys = ON')

	const adapter = {
		execSync: (sql) => db.exec(sql),
		getFirstSync: (sql, ...args) => db.prepare(sql).get(...args) ?? null,
		getAllSync: (sql, ...args) => db.prepare(sql).all(...args),
		runSync: (sql, ...args) => db.prepare(sql).run(...args),
	}

	const rows = (sql) => plain(db.prepare(sql).all())

	const snapshot = () =>
		[
			'artists',
			'tracks',
			'bilibili_metadata',
			'playlists',
			'playlist_tracks',
			'play_history',
			'sqlite_sequence',
		].map((table) => rows(`SELECT * FROM ${table} ORDER BY rowid`))

	return { db, adapter, rows, snapshot }
}

const single = {
	uniqueKey: 'desktop-single',
	source: 'bilibili',
	title: 'Single',
	artistName: 'Artist',
	coverUrl: 'https://example.org/cover.jpg',
	duration: 180,
	bilibiliTrack: {
		artist: { remoteId: '42', avatarUrl: 'https://example.org/avatar.jpg' },
		bilibiliMetadata: { bvid: 'BV1single', cid: 11, isMultiPage: false },
	},
}

const page = {
	...single,
	uniqueKey: 'desktop-page',
	title: 'Part 2',
	artistId: '42',
	bilibiliTrack: {
		bilibiliMetadata: { bvid: 'BV1multi', cid: 22, isMultiPage: true },
	},
}

const youtube = {
	uniqueKey: 'desktop-youtube',
	source: 'youtube',
	title: 'Song',
	artistName: 'Singer',
	coverUrl: null,
	duration: 150,
	youtubeSong: { videoId: 'abcdefghijk', artistUrl: '' },
}

const playlist = {
	id: 'desktop-id',
	name: 'Shared',
	description: 'Updated on desktop',
	createdAt: 1700000000000,
	updatedAt: 1700000001000,
	tracks: [single, page, youtube, single],
}

const manifest = {
	version: 2,
	app: 'vvplayer-desktop',
	exportedAt: '2026-06-01T00:00:00Z',
	bilibiliCookie: ' SESSDATA = session== ; bili_jct=csrf; DedeUserID=42',
	youtubeAccount: { cookie: 'SAPISID=session' },
	desktopData: {
		settings: {
			radioQueueLength: 25,
			defaultScene: 'vocaloid_jp',
			accentPreset: 'cover',
			volume: 0.5,
		},
		playlists: [
			playlist,
			{ ...playlist, id: 'new', name: 'New', tracks: [page] },
		],
		playEvents: [
			{ id: 'e1', track: single, playedAt: 1700000002000, listenedSec: 83 },
			{ id: 'e2', track: youtube, playedAt: 1700000002000, listenedSec: 150 },
		],
		history: [
			{ track: single, playedAt: 1700000002000 },
			{ track: page, playedAt: 1700000003000 },
			{ track: single, playedAt: 1700000004000 },
		],
	},
}

const existing = {
	version: 6,
	state: {
		bbplayerToken: 'mobile-only',
		bilibiliCookie: { SESSDATA: 'old' },
		settings: {
			accentPreset: 'teto',
			themeMode: 'dark',
			trackRadioQueueLength: 3,
			radioQueueLength: 10,
		},
	},
}

void test('desktop archive merges with the migrated mobile library and is idempotent', (t) => {
	const { db, adapter, rows, snapshot } = mobileDatabase(t)
	db.exec(`
		INSERT INTO playlists (title, type, updated_at) VALUES
			('Shared', 'favorite', 1), ('Shared', 'local', 2), ('Mobile only', 'local', 3);
		INSERT INTO artists (name, source, remote_id) VALUES ('Old name', 'bilibili', '42');
		INSERT INTO tracks (unique_key, title, source) VALUES
			('local::song', 'Keep me', 'local'), ('bilibili::BV1single', 'Old title', 'bilibili');
		INSERT INTO playlist_tracks (playlist_id, track_id, sort_key) VALUES
			(2, 1, 'a0'), (2, 2, 'a3'), (3, 1, 'a0');
		INSERT INTO play_history (track_id, start_time, duration_played, completed)
			VALUES (2, 1700000004000, 12, 0);
	`)
	assert.equal(isDesktopBackupManifest(manifest), true)
	assert.equal(isDesktopBackupManifest({ version: 2, mmkv: {} }), false)
	restoreDesktopManifestToSqlite(adapter, manifest)
	const first = snapshot()
	restoreDesktopManifestToSqlite(adapter, manifest)
	assert.deepEqual(snapshot(), first)
	assert.deepEqual(rows('PRAGMA foreign_key_check'), [])
	assert.deepEqual(
		rows('SELECT name, source, remote_id, avatar_url FROM artists ORDER BY id'),
		[
			{
				name: 'Artist',
				source: 'bilibili',
				remote_id: '42',
				avatar_url: single.bilibiliTrack.artist.avatarUrl,
			},
			{
				name: 'Singer',
				source: 'youtube',
				remote_id: 'name:Singer',
				avatar_url: null,
			},
		],
	)
	assert.deepEqual(
		rows('SELECT unique_key, title, youtube_video_id FROM tracks ORDER BY id'),
		[
			{ unique_key: 'local::song', title: 'Keep me', youtube_video_id: null },
			{
				unique_key: 'bilibili::BV1single',
				title: 'Single',
				youtube_video_id: null,
			},
			{
				unique_key: 'bilibili::BV1multi::22',
				title: 'Part 2',
				youtube_video_id: null,
			},
			{
				unique_key: 'youtube::abcdefghijk',
				title: 'Song',
				youtube_video_id: 'abcdefghijk',
			},
		],
	)
	assert.deepEqual(
		rows(
			'SELECT bvid, cid, is_multi_page FROM bilibili_metadata ORDER BY track_id',
		),
		[
			{ bvid: 'BV1single', cid: 11, is_multi_page: 0 },
			{ bvid: 'BV1multi', cid: 22, is_multi_page: 1 },
		],
	)
	assert.deepEqual(
		rows(
			'SELECT title, type, item_count, updated_at FROM playlists ORDER BY id',
		),
		[
			{ title: 'Shared', type: 'favorite', item_count: 0, updated_at: 1 },
			{
				title: 'Shared',
				type: 'local',
				item_count: 4,
				updated_at: playlist.updatedAt,
			},
			{ title: 'Mobile only', type: 'local', item_count: 0, updated_at: 3 },
			{
				title: 'New',
				type: 'local',
				item_count: 1,
				updated_at: playlist.updatedAt,
			},
		],
	)
	assert.deepEqual(
		rows('SELECT cover_url, description FROM playlists WHERE id = 2'),
		[{ cover_url: single.coverUrl, description: playlist.description }],
	)

	const next = generateKeyBetween('a3', null)

	assert.deepEqual(
		rows(
			'SELECT playlist_id, track_id, sort_key FROM playlist_tracks ORDER BY playlist_id, sort_key',
		),
		[
			{ playlist_id: 2, track_id: 1, sort_key: 'a0' },
			{ playlist_id: 2, track_id: 2, sort_key: 'a3' },
			{ playlist_id: 2, track_id: 3, sort_key: next },
			{ playlist_id: 2, track_id: 4, sort_key: generateKeyBetween(next, null) },
			{ playlist_id: 3, track_id: 1, sort_key: 'a0' },
			{ playlist_id: 4, track_id: 3, sort_key: generateKeyBetween(null, null) },
		],
	)
	assert.deepEqual(
		rows(
			'SELECT track_id, start_time, duration_played, completed FROM play_history ORDER BY start_time, track_id',
		),
		[
			{
				track_id: 2,
				start_time: 1700000002000,
				duration_played: 83,
				completed: 0,
			},
			{
				track_id: 4,
				start_time: 1700000002000,
				duration_played: 150,
				completed: 1,
			},
			{
				track_id: 3,
				start_time: 1700000003000,
				duration_played: 0,
				completed: 0,
			},
			{
				track_id: 2,
				start_time: 1700000004000,
				duration_played: 12,
				completed: 0,
			},
		],
	)
})

void test('preserves mobile-only settings and maps shared preferences and cookies', () => {
	const raw = mergeDesktopAppStorage(JSON.stringify(existing), manifest)
	assert.equal(mergeDesktopAppStorage(raw, manifest), raw)
	assert.deepEqual(JSON.parse(raw), {
		version: 6,
		state: {
			bbplayerToken: 'mobile-only',
			bilibiliCookie: {
				SESSDATA: 'session==',
				bili_jct: 'csrf',
				DedeUserID: '42',
			},
			settings: {
				themeMode: 'dark',
				trackRadioQueueLength: 3,
				radioQueueLength: 25,
				accentPreset: 'system',
				defaultVVScene: 'vocaloid_jp',
			},
		},
	})
	assert.deepEqual(
		plain(
			parseCookieStringToMap(
				' a = b=c ; ;=no; empty=;broken; x=1\r2;\ny=2; ok=3 ',
			),
		),
		{ a: 'b=c', ok: '3' },
	)

	const other = structuredClone(manifest)
	delete other.bilibiliCookie
	other.desktopData.settings = {
		radioQueueLength: 999,
		defaultScene: 'invalid',
		accentPreset: 'invalid',
	}
	assert.deepEqual(
		JSON.parse(mergeDesktopAppStorage(JSON.stringify(existing), other)),
		existing,
	)

	for (const length of [15, 25, 40, 60]) {
		other.desktopData.settings = {
			radioQueueLength: length,
			defaultScene: 'vocaloid_cn',
			accentPreset: 'kafu',
		}
		const fresh = JSON.parse(mergeDesktopAppStorage(undefined, other))
		assert.deepEqual(fresh.state.settings, {
			radioQueueLength: length,
			defaultVVScene: 'vocaloid_cn',
			accentPreset: 'kafu',
		})
	}
})

void test('rejects corrupt data before writing and rolls back a failed history insert', (t) => {
	const { db, adapter, snapshot } = mobileDatabase(t)
	const before = snapshot()
	const data = manifest.desktopData

	for (const desktopData of [
		null,
		{},
		{ ...data, playlists: [null] },
		{ ...data, history: [null] },
		{ ...data, playEvents: [{ ...data.playEvents[0], listenedSec: -1 }] },
		{
			...data,
			playlists: [{ ...playlist, tracks: [{ ...youtube, youtubeSong: {} }] }],
		},
		{
			...data,
			playlists: [
				{
					...playlist,
					tracks: [
						{
							...page,
							bilibiliTrack: {
								bilibiliMetadata: { bvid: 'BV1', isMultiPage: true },
							},
						},
					],
				},
			],
		},
	]) {
		assert.throws(
			() =>
				restoreDesktopManifestToSqlite(adapter, { ...manifest, desktopData }),
			{ message: '桌面端备份文件格式无效' },
		)
	}

	db.exec(`CREATE TRIGGER abort_history BEFORE INSERT ON play_history
		BEGIN SELECT RAISE(ABORT, 'history failure'); END`)
	assert.throws(
		() => restoreDesktopManifestToSqlite(adapter, manifest),
		/history failure/,
	)
	assert.deepEqual(snapshot(), before)
	assert.equal(db.isTransaction, false)
})

void test('local and WebDAV restores read desktop ZIPs through the same mobile import path', async (t) => {
	const { adapter, snapshot, rows } = mobileDatabase(t)

	const zip = writeZip(
		new Map([['manifest.json', Buffer.from(JSON.stringify(manifest))]]),
	)

	const files = new Map([['local.vvplayer', zip]])

	const remote = new Map([
		['/BBPlayer/backup-legacy.bbplayer', zip],
		['/BBPlayer/other.zip', zip],
	])

	const mmkv = new Map([['app-storage', JSON.stringify(existing)]])
	const events = []
	const sessions = []
	const deleted = []

	class File {
		constructor(...path) {
			this.uri = path.join('/')
		}
		get exists() {
			return files.has(this.uri)
		}
		bytesSync() {
			return files.get(this.uri)
		}
		write(bytes) {
			files.set(this.uri, Buffer.from(bytes))
		}
		delete() {
			deleted.push(this.uri)
			files.delete(this.uri)
		}
	}

	const client = {
		ensureDirectory: (dir) => assert.equal(dir, '/BBPlayer'),
		listDirectory: () =>
			[...remote.keys()].map((path) => ({
				type: 'file',
				name: path.split('/').at(-1),
				path,
			})),
		downloadFile: (path) => remote.get(path),
		uploadFile: (path, bytes) => remote.set(path, Buffer.from(bytes)),
	}

	const mobile = tsModuleLoader({
		jszip: JSZip,
		'expo-file-system': { File, Paths: { cache: 'cache' } },
		'expo-sqlite': {},
		expo: {},
		'@/components/modals/AlertModal': {},
		'expo-secure-store': { setItemAsync: async () => {} },
		'@bbplayer/orpheus': {
			Orpheus: {
				importYouTubeMusicSessionJson: (json) =>
					sessions.push(JSON.parse(json)),
			},
		},
		'@/hooks/stores/playbackContextStore': {},
		'@/lib/db/db': { expoDb: adapter },
		'@/lib/db/migrations': {},
		'@/utils/mmkv': {
			zustandStorage: { getItem: (key) => mmkv.get(key) },
			storage: {
				getString: (key) => mmkv.get(key),
				set: (key, value) => mmkv.set(key, value),
			},
		},
		'@/utils/log': {
			extend: () => ({ info: (event) => events.push(event) }),
		},
		'@/utils/startup-screen': {},
		'@/utils/toast': {},
		'@/utils/error-handling': {},
		'@/lib/config/queryClient': {},
		'@/lib/backup/export': { createBackup: () => 'local.vvplayer' },
		'./webdav-client': {
			configureWebDavTransport: () => {},
			createWebDavClient: () => client,
		},
		react: { useEffect: () => {}, useRef: (current) => ({ current }) },
		'@/hooks/utils/useTracedQuery': {
			useTracedMutation: (options) => options,
			useTracedQuery: (options) => options,
		},
	})

	const { restoreBackup } = mobile('lib/backup/import.ts')
	await restoreBackup('local.vvplayer')
	const saved = snapshot()
	assert.equal(rows('SELECT * FROM tracks').length, 3)
	assert.equal(
		JSON.parse(mmkv.get('app-storage')).state.settings.accentPreset,
		'system',
	)

	const { useAppStore } = mobile('hooks/stores/useAppStore.ts')
	const settings = useAppStore.getState().settings
	assert.equal(settings.defaultVVScene, 'jp_vocaloid')
	assert.equal(settings.radioQueueLength, 25)
	assert.equal(settings.trackRadioQueueLength, 3)
	assert.equal(settings.accentPreset, 'system')

	const { normalizeWebDavBackupConfig, useWebDavBackups } = mobile(
		'hooks/queries/backup.ts',
	)

	const { useCloudBackupMutation, useCloudRestoreMutation } = mobile(
		'hooks/mutations/backup.ts',
	)

	const config = normalizeWebDavBackupConfig({
		baseUrl: 'https://example.org',
		username: 'user',
		directory: '',
	})

	const credentials = { config, password: 'test' }
	await useCloudBackupMutation().mutationFn(credentials)
	const entries = await useWebDavBackups(config, credentials.password).queryFn()
	assert.equal(entries.length, 2)
	assert.equal(entries[0].path, '/BBPlayer/backup-legacy.bbplayer')
	assert.match(entries[1].path, /^\/BBPlayer\/backup-.+\.vvplayer$/)
	assert.deepEqual(remote.get(entries[1].path), zip)

	for (const entry of entries) {
		await useCloudRestoreMutation().mutationFn({ ...credentials, entry })
		assert.deepEqual(snapshot(), saved)
		assert.match(deleted.at(-1), /^cache\/.+\.vvplayer$/)
	}

	assert.equal(files.size, 0)
	assert.deepEqual(events, Array(3).fill('backup.desktop.restored'))
	assert.deepEqual(sessions, Array(3).fill(manifest.youtubeAccount))
})
