import { type as arkType } from 'arktype'

/**
 * v2 backups require database-owned JS migration records and cannot be
 * safely reconstructed from legacy MMKV flags.
 */
export const BACKUP_VERSION = 2

/** 备份清单，嵌入 ZIP 文件的 manifest.json。 */
export interface BackupManifest {
	version: typeof BACKUP_VERSION
	exportedAt: string
	mmkv: {
		'app-storage': string
		startup_screen?: 'home' | 'library'
		'playback-context-store'?: string
		'shared-playlist-members': string
	}
	orpheus: OrpheusBackupData
	youtubeAccount?: {
		cookie: string
		sapisid?: string
		accountName?: string
		channelHandle?: string
		avatarUrl?: string
		email?: string
		rawSessionJson?: string
	}
}

/** Orpheus 原生端 exportData() 返回的数据结构。 */
export interface OrpheusBackupData {
	playerQueue: Record<string, boolean | string | number>
	loudness: Record<string, number>
	/** 真峰值，仅 Android 导出；旧备份没有这个字段 */
	loudnessTruePeak?: Record<string, number>
}

// Validate the fields shared with mobile. Desktop-only preferences and caches stay in the archive.
const trackFields = arkType({
	uniqueKey: 'string > 0',
	title: 'string',
	artistName: 'string',
	'artistId?': 'string | null',
	'artistAvatarUrl?': 'string | null',
	'coverUrl?': 'string | null',
	duration: 'number >= 0',
})

const bilibiliMetadata = arkType({
	bvid: 'string > 0',
	'cid?': 'number.integer | null',
	'isMultiPage?': 'boolean',
	'videoIsValid?': 'boolean',
}).narrow(({ cid, isMultiPage }) => !isMultiPage || (cid != null && cid > 0))

const desktopTrack = trackFields.and(
	arkType({
		source: "'bilibili'",
		bilibiliTrack: {
			bilibiliMetadata,
			'artist?': arkType({
				'remoteId?': 'string | null',
				'avatarUrl?': 'string | null',
			}).or('null'),
		},
	}).or({
		source: "'youtube'",
		youtubeSong: {
			videoId: 'string > 0',
			'artistUrl?': 'string',
			'artistChannelId?': 'string',
			'artistAvatarUrl?': 'string | null',
		},
	}),
)

const desktopPlaylist = arkType({
	id: 'string',
	name: 'string > 0',
	description: 'string',
	createdAt: 'number.integer >= 0',
	updatedAt: 'number.integer >= 0',
	tracks: desktopTrack.array(),
})

const historyItem = arkType({
	track: desktopTrack,
	playedAt: 'number.integer >= 0',
})

const playEvent = historyItem.and({
	id: 'string',
	listenedSec: 'number > 0',
})

const desktopSettings = arkType({
	'radioQueueLength?': 'number',
	'defaultScene?': 'string',
	'accentPreset?': 'string',
})

export const desktopBackupData = arkType({
	settings: desktopSettings,
	playlists: desktopPlaylist.array(),
	playEvents: playEvent.array(),
	history: historyItem.array(),
})

export type DesktopBackupTrack = typeof desktopTrack.infer

export type DesktopLocalPlaylist = typeof desktopPlaylist.infer

export type DesktopPlayEvent = typeof playEvent.infer

export type DesktopHistoryItem = typeof historyItem.infer

export type DesktopSettingsSnapshot = typeof desktopSettings.infer

export type DesktopBackupData = typeof desktopBackupData.infer

export interface DesktopBackupManifest {
	version: typeof BACKUP_VERSION
	exportedAt: string
	app: 'vvplayer-desktop'
	desktopData: DesktopBackupData
	bilibiliCookie?: string
	youtubeAccount?: BackupManifest['youtubeAccount']
}

export type AnyBackupManifest = BackupManifest | DesktopBackupManifest

export function isDesktopBackupManifest(
	manifest: AnyBackupManifest,
): manifest is DesktopBackupManifest {
	return (
		manifest.version === BACKUP_VERSION &&
		'app' in manifest &&
		manifest.app === 'vvplayer-desktop'
	)
}
