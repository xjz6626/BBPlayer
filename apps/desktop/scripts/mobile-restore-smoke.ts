import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'

import { DesktopBackup } from '../src/main/backup'
import { validateSettings, type DesktopBackupData } from '../src/main/storage'
import { readZip, writeZip } from '../src/main/zipArchive'
import type {
	BackupRestoreMode,
	DesktopSettings,
	BackupRestoreSummary,
} from '../src/shared/ipc'

async function main() {
	const directory = mkdtempSync(join(tmpdir(), 'bbplayer-restore-smoke-'))

	try {
		const databasePath = join(directory, 'database.db')
		const database = new DatabaseSync(':memory:')
		database.exec(`
		CREATE TABLE artists (
			id INTEGER PRIMARY KEY,
			name TEXT NOT NULL,
			signature TEXT,
			avatar_url TEXT,
			source TEXT NOT NULL,
			remote_id TEXT,
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL
		);
		CREATE TABLE tracks (
			id INTEGER PRIMARY KEY,
			unique_key TEXT NOT NULL,
			title TEXT NOT NULL,
			artist_id INTEGER,
			cover_url TEXT,
			duration INTEGER,
			created_at INTEGER NOT NULL,
			source TEXT NOT NULL,
			youtube_video_id TEXT,
			updated_at INTEGER NOT NULL
		);
		CREATE TABLE bilibili_metadata (
			track_id INTEGER PRIMARY KEY,
			bvid TEXT NOT NULL,
			cid INTEGER,
			is_multi_page INTEGER NOT NULL,
			main_track_title TEXT,
			video_is_valid INTEGER NOT NULL DEFAULT 1
		);
		CREATE TABLE playlists (
			id INTEGER PRIMARY KEY,
			title TEXT NOT NULL,
			author_id INTEGER,
			description TEXT,
			cover_url TEXT,
			item_count INTEGER NOT NULL DEFAULT 0,
			player_preference TEXT NOT NULL DEFAULT 'inherit',
			created_at INTEGER NOT NULL,
			updated_at INTEGER NOT NULL,
			type TEXT NOT NULL,
			remote_sync_id INTEGER,
			last_synced_at INTEGER,
			share_id TEXT,
			share_role TEXT,
			last_share_sync_at INTEGER,
			is_pinned INTEGER NOT NULL DEFAULT 0
		);
		CREATE TABLE playlist_tracks (
			playlist_id INTEGER NOT NULL,
			track_id INTEGER NOT NULL,
			sort_key TEXT NOT NULL,
			created_at INTEGER NOT NULL
		);
		CREATE TABLE play_history (
			id INTEGER PRIMARY KEY,
			track_id INTEGER NOT NULL,
			start_time INTEGER NOT NULL,
			duration_played INTEGER NOT NULL,
			completed INTEGER NOT NULL,
			created_at INTEGER NOT NULL
		);
		INSERT INTO artists (id, name, source, remote_id, created_at, updated_at)
			VALUES (1, '歌手', 'bilibili', '123', 1700000000000, 1700000000000);
		INSERT INTO tracks (id, unique_key, title, artist_id, duration, created_at, source, youtube_video_id, updated_at)
			VALUES (1, 'mobile-bili', '示例 B 站歌曲', 1, 191, 1700000000000, 'bilibili', NULL, 1700000000000);
		INSERT INTO tracks (id, unique_key, title, artist_id, duration, created_at, source, youtube_video_id, updated_at)
			VALUES (2, 'mobile-youtube', '示例 YouTube 歌曲', 1, 205, 1700000000000, 'youtube', 'yt-video', 1700000000000);
		INSERT INTO bilibili_metadata (track_id, bvid, cid, is_multi_page)
			VALUES (1, 'BV1abc', 789, 0);
		INSERT INTO playlists (id, title, description, created_at, updated_at, type)
			VALUES (4, '手机歌单', '备份歌单', 1700000000000, 1700000001000, 'local');
		INSERT INTO playlist_tracks (playlist_id, track_id, sort_key, created_at) VALUES (4, 1, 'a0', 1700000000000);
		INSERT INTO playlist_tracks (playlist_id, track_id, sort_key, created_at) VALUES (4, 2, 'a1', 1700000000000);
		INSERT INTO play_history (id, track_id, start_time, duration_played, completed, created_at)
			VALUES (7, 1, 1700000002000, 95, 0, 1700000002000);
	`)
		database.exec(`VACUUM INTO '${databasePath.replaceAll("'", "''")}'`)
		database.close()

		const manifest = {
			version: 2,
			exportedAt: new Date().toISOString(),
			mmkv: {
				'app-storage': JSON.stringify({
					version: 6,
					state: {
						bilibiliCookie: {
							SESSDATA: 'session-token',
							bili_jct: 'csrf-token',
							DedeUserID: '123',
						},
						settings: {
							radioQueueLength: 25,
							accentPreset: 'system',
							defaultVVScene: 'vocaloid_jp',
						},
					},
				}),
			},
			youtubeAccount: {
				cookie: 'SAPISID=yt-session',
				sapisid: 'yt-session',
				accountName: '示例 YouTube 用户',
				rawSessionJson: JSON.stringify({ cookie: 'SAPISID=yt-session' }),
			},
		}

		const archive = writeZip(
			new Map([
				['manifest.json', Buffer.from(JSON.stringify(manifest))],
				['database.db', readFileSync(databasePath)],
			]),
		)

		let restored: DesktopBackupData | undefined
		let restoredMode: BackupRestoreMode | undefined
		let settings: Partial<DesktopSettings> = {}
		let importedCookie = ''
		let importedYouTube = ''

		const storage = {
			getBackupData: (): DesktopBackupData => {
				if (restored)
					return {
						...restored,
						settings: { ...restored.settings, ...settings },
					}

				return {
					settings: validateSettings({}),
					playlists: [],
					history: [],
					radioSeeds: {},
					lyricOverrides: {},
					overlay: {
						config: {
							locked: false,
							fontSize: 28,
							opacity: 1,
							showTranslation: true,
						},
					},
					playEvents: [],
					resumePositions: [],
				}
			},
			restoreBackupData(
				data: DesktopBackupData,
				mode: BackupRestoreMode,
			): BackupRestoreSummary {
				restored = data
				restoredMode = mode

				return {
					playlists: 1,
					lyricOverrides: 0,
					playEvents: 1,
					resumePositions: 0,
					bilibiliAccountSynced: false,
				}
			},
			updateSettings(patch: Partial<DesktopSettings>) {
				settings = patch
			},
		}

		const auth = {
			async importBilibiliCookie(cookie: string) {
				importedCookie = cookie
			},
			async importYouTubeCookieOrJson(input: string) {
				importedYouTube = input
			},
			exportCredentialsForBackup() {
				return {
					bilibiliCookie: 'SESSDATA=desktop-session; bili_jct=desktop-csrf',
					youtubeAccount: {
						cookie: 'SAPISID=desktop-yt-session',
						sapisid: 'desktop-yt-session',
						accountName: '桌面 YouTube 用户',
					},
				}
			},
		}

		const backup = new DesktopBackup(storage, auth)
		const summary = await backup.restoreArchive(archive, 'overwrite')
		assert.ok(restored)
		const data = restored

		assert.equal(restoredMode, 'overwrite')
		assert.equal(data.playlists[0]?.name, '手机歌单')
		assert.deepEqual(
			data.playlists[0]?.tracks.map(({ source }) => source),
			['bilibili', 'youtube'],
		)
		assert.equal(data.history[0]?.playedAt, 1700000002000)
		assert.equal(data.playEvents[0]?.listenedSec, 95)
		assert.deepEqual(settings, {
			radioQueueLength: 25,
			accentPreset: 'cover',
			defaultScene: 'vocaloid_jp',
		})
		assert.match(importedCookie, /SESSDATA=session-token/)
		assert.match(importedCookie, /bili_jct=csrf-token/)
		assert.equal(summary.bilibiliAccountSynced, true)
		assert.equal(summary.youtubeAccountSynced, true)
		assert.match(importedYouTube, /SAPISID=yt-session/)
		assert.equal(summary.mobileBackup, true)
		assert.equal(summary.tracks, 2)

		const desktopArchive = backup.exportArchive()

		// SAFETY: exportArchive writes a manifest.json entry using the ZIP archive helper.
		const desktopManifest = JSON.parse(
			readZip(desktopArchive).get('manifest.json')?.toString('utf8') ?? '',
		) as { bilibiliCookie: string; youtubeAccount: { cookie: string } }

		assert.match(desktopManifest.bilibiliCookie, /desktop-session/)
		assert.match(desktopManifest.youtubeAccount.cookie, /desktop-yt-session/)

		importedCookie = ''
		importedYouTube = ''

		const desktopSummary = await backup.restoreArchive(
			desktopArchive,
			'overwrite',
		)

		assert.equal(desktopSummary.bilibiliAccountSynced, true)
		assert.equal(desktopSummary.youtubeAccountSynced, true)
		assert.match(importedCookie, /desktop-session/)
		assert.match(importedYouTube, /desktop-yt-session/)
		assert.equal(restored?.playlists[0]?.tracks.length, 2)
		assert.equal(restored?.playlists[0]?.name, '手机歌单')
		assert.equal(restored?.history[0]?.playedAt, 1700000002000)
		assert.equal(restored?.playEvents[0]?.listenedSec, 95)
		assert.equal(restored?.settings.radioQueueLength, 25)
		assert.equal(restored?.settings.defaultScene, 'vocaloid_jp')
		assert.equal(restored?.settings.accentPreset, 'cover')

		manifest.mmkv['app-storage'] = JSON.stringify({
			settings: {
				radioQueueLength: 30,
				accentPreset: 'teto',
				defaultVVScene: 'invalid',
			},
		})
		const entries = readZip(archive)
		entries.set('manifest.json', Buffer.from(JSON.stringify(manifest)))
		await backup.restoreArchive(writeZip(entries), 'merge')
		assert.deepEqual(settings, { radioQueueLength: 30, accentPreset: 'teto' })

		manifest.mmkv['app-storage'] = JSON.stringify({
			state: { settings: { defaultVVScene: 'cn_vocaloid' } },
			version: 6,
		})
		entries.set('manifest.json', Buffer.from(JSON.stringify(manifest)))
		await backup.restoreArchive(writeZip(entries), 'merge')
		assert.deepEqual(settings, { defaultScene: 'vocaloid_cn' })
	} finally {
		rmSync(directory, { recursive: true, force: true })
	}

	process.stdout.write('Mobile backup restore smoke test passed\n')
}

void main().catch(() => {
	process.stderr.write('Mobile backup restore smoke test failed\n')
	process.exitCode = 1
})
