import { basename } from 'node:path'

import { dialog, ipcMain, shell, type BrowserWindow } from 'electron'

import type { IpcArgs, IpcChannel, IpcResult } from '../shared/ipc'

import type { DesktopAuth } from './auth'
import type { DesktopBackup } from './backup'
import { loadBiliSubtitleTrack, type BilibiliClient } from './bilibili'
import type { CommentsService } from './comments'
import type { ExternalImportService } from './externalImport'
import type { LocalLibrary } from './library'
import type { LyricsService } from './lyrics'
import type { LyricsOverlay } from './lyricsOverlay'
import type { OfflineCache } from './offlineCache'
import type { MediaProxy } from './proxy'
import type { DesktopServices } from './services'
import type { PlayStats } from './stats'
import { writeAtomic, type DesktopStorage } from './storage'
import type { WebDavBackups } from './webdav'
import type { YouTubeClient } from './youtube'

interface DataServices {
	cache: OfflineCache
	stats: PlayStats
	backup: DesktopBackup
	webdav: WebDavBackups
}

async function openDirectory(path: string) {
	const error = await shell.openPath(path)

	if (error) throw new Error(error)
}

export function registerIpc(
	getWindow: () => BrowserWindow | null,
	auth: DesktopAuth,
	storage: DesktopStorage,
	bilibili: BilibiliClient,
	youtube: YouTubeClient,
	proxy: MediaProxy,
	services: DesktopServices,
	lyrics: LyricsService,
	overlay: LyricsOverlay,
	comments: CommentsService,
	library: LocalLibrary,
	externalImport: ExternalImportService,
	{ cache, stats, backup, webdav }: DataServices,
) {
	const handle = <Channel extends IpcChannel>(
		channel: Channel,
		handler: (
			window: BrowserWindow,
			...args: IpcArgs<Channel>
		) => IpcResult<Channel> | Promise<IpcResult<Channel>>,
		allowOverlay = false,
	) => {
		ipcMain.handle(channel, (event, ...args: IpcArgs<Channel>) => {
			const window = getWindow()
			const overlayWindow = allowOverlay ? overlay.getWindow() : null

			const sender =
				event.sender === overlayWindow?.webContents ? overlayWindow : window

			if (
				!sender ||
				event.sender !== sender.webContents ||
				event.senderFrame !== sender.webContents.mainFrame
			)
				throw new Error('Unauthorized VVPlayer IPC sender')

			return handler(sender, ...args)
		})
	}

	const updateAuth = async (
		request: ReturnType<DesktopAuth['loginBilibili']>,
	) => {
		const state = await request
		youtube.clearSignedInnertube()
		proxy.clearStreams()

		return state
	}

	handle('auth:getState', () => auth.getState())
	handle('auth:loginBilibili', (window) =>
		updateAuth(auth.loginBilibili(window)),
	)
	handle('auth:importBilibiliCookie', (_window, cookie) =>
		updateAuth(auth.importBilibiliCookie(cookie)),
	)
	handle('auth:importYouTubeSession', (_window, input) =>
		updateAuth(auth.importYouTubeCookieOrJson(input)),
	)
	handle('auth:logoutBilibili', () => updateAuth(auth.logoutBilibili()))
	handle('auth:loginYouTube', (window) => updateAuth(auth.loginYouTube(window)))
	handle('auth:logoutYouTube', () => updateAuth(auth.logoutYouTube()))

	handle('settings:get', () => storage.getSettings())
	handle('settings:update', (_window, patch) => storage.updateSettings(patch))

	handle('settings:getDataDir', () => storage.dataDir)
	handle('settings:openDataDir', () => openDirectory(storage.dataDir))

	handle('cache:list', () => cache.list())
	handle('cache:downloadTrack', (_window, track) => cache.downloadTrack(track))
	handle('cache:downloadTracks', (_window, tracks) =>
		cache.downloadTracks(tracks),
	)
	handle('cache:remove', (_window, uniqueKey) => cache.remove(uniqueKey))
	handle('cache:clear', () => cache.clear())
	handle('cache:openDir', () => openDirectory(cache.cacheDir))

	handle('stats:recordPlayDuration', (_window, { track, listenedSec }) =>
		storage.recordPlayDuration(track, listenedSec),
	)
	handle('stats:getSummary', (_window, days) => stats.getSummary(days))
	handle('stats:getHistory', (_window, params) =>
		stats.getHistory(params?.keyword, params?.limit),
	)
	handle('stats:clearHistory', () => storage.clearHistory())

	handle('podcast:getResumePosition', (_window, uniqueKey) =>
		storage.getResumePosition(uniqueKey),
	)
	handle(
		'podcast:saveResumePosition',
		(_window, { track, positionSec, durationSec, isPodcast }) =>
			storage.saveResumePosition(track, positionSec, durationSec, isPodcast),
	)
	handle('podcast:clearResumePosition', (_window, uniqueKey) =>
		storage.clearResumePosition(uniqueKey),
	)
	handle('podcast:listResumePositions', () => storage.listResumePositions())

	handle('subtitles:getBiliSubtitles', (_window, track) =>
		bilibili.getBiliSubtitles(track),
	)
	handle('subtitles:loadBiliSubtitleTrack', (_window, url) =>
		loadBiliSubtitleTrack(url),
	)
	handle(
		'subtitles:exportLrc',
		async (window, { defaultFileName, lrcContent }) => {
			const name = basename(defaultFileName.replaceAll('\\', '/'))

			const defaultPath =
				name && name !== '.' && name !== '..' ? name : 'subtitles.lrc'

			const { canceled, filePath } = await dialog.showSaveDialog(window, {
				defaultPath,
				filters: [{ name: 'LRC Lyrics', extensions: ['lrc'] }],
			})

			if (canceled || !filePath) return { saved: false }
			writeAtomic(filePath, lrcContent)

			return { saved: true, filePath }
		},
	)

	handle('backup:exportLocal', (window) => backup.exportLocal(window))
	handle('backup:importLocal', (window, mode) =>
		backup.importLocal(window, mode),
	)
	handle('backup:getWebDavConfig', () => webdav.getConfig())
	handle('backup:saveWebDavConfig', (_window, config) =>
		webdav.saveConfig(config),
	)
	handle('backup:testWebDav', () => webdav.test())
	handle('backup:listWebDavBackups', () => webdav.list())
	handle('backup:uploadWebDavBackup', () => webdav.upload())
	handle('backup:restoreWebDavBackup', (_window, { remotePath, mode }) =>
		webdav.restore(remotePath, mode),
	)

	handle('discover:getHome', (_window, params) =>
		services.getDiscoverHome(params),
	)
	handle('discover:getThemeFeed', (_window, params) =>
		services.getThemeFeed(params),
	)
	handle('discover:getWeeklyRank', (_window, refresh) =>
		bilibili.getWeeklyVocalRank(refresh),
	)
	handle('search:query', (_window, params) => services.searchUnified(params))

	handle('player:resolveStreamUrl', (_window, track) =>
		proxy.resolveTrack(track),
	)
	handle('player:getImageProxyUrl', (_window, url) => proxy.imageUrl(url))
	handle('player:recordHistory', (_window, track) =>
		storage.recordHistory(track),
	)

	handle('radio:startRoaming', (_window, params) =>
		services.startRoaming(params),
	)
	handle('radio:startSimilarRadio', (_window, params) =>
		services.startSimilarRadio(params),
	)
	handle('favorite:favoriteTracksSmart', (_window, tracks) =>
		services.favoriteTracksSmart(tracks),
	)

	handle('lyrics:getForTrack', (_window, track) => lyrics.getForTrack(track))
	handle('lyrics:searchCandidates', (_window, params) =>
		lyrics.searchCandidates(params),
	)
	handle('lyrics:selectCandidate', (_window, params) =>
		lyrics.selectCandidate(params),
	)
	handle('lyrics:saveOverride', (_window, params) =>
		lyrics.saveOverride(params),
	)
	handle('lyrics:setOffset', (_window, params) => lyrics.setOffset(params))
	handle('lyrics:resetOverride', (_window, uniqueKey) =>
		lyrics.resetOverride(uniqueKey),
	)

	handle('overlay:getState', () => overlay.getState(), true)
	handle('overlay:getPlayback', () => overlay.getPlayback(), true)
	handle('overlay:toggle', () => overlay.toggle(), true)
	handle(
		'overlay:setVisible',
		(_window, visible) => overlay.setVisible(visible),
		true,
	)
	handle(
		'overlay:setLocked',
		(_window, locked) => overlay.setLocked(locked),
		true,
	)
	handle(
		'overlay:updateConfig',
		(_window, patch) => overlay.updateConfig(patch),
		true,
	)
	handle('overlay:pushPlayback', (_window, payload) =>
		overlay.pushPlayback(payload),
	)

	handle('comments:getMain', (_window, params) => comments.getMain(params))
	handle('comments:getReplies', (_window, params) =>
		comments.getReplies(params),
	)
	handle('comments:toggleLike', (_window, params) =>
		comments.toggleLike(params),
	)

	handle('library:listLocalPlaylists', () => library.listLocalPlaylists())
	handle('library:createLocalPlaylist', (_window, params) =>
		library.createLocalPlaylist(params.name, params.description),
	)
	handle('library:updateLocalPlaylist', (_window, params) =>
		library.updateLocalPlaylist(params),
	)
	handle('library:deleteLocalPlaylist', (_window, id) =>
		library.deleteLocalPlaylist(id),
	)
	handle('library:addTracksToLocalPlaylist', (_window, params) =>
		library.addTracksToLocalPlaylist(params),
	)
	handle('library:removeTrackFromLocalPlaylist', (_window, params) =>
		library.removeTrackFromLocalPlaylist(params),
	)
	handle('library:reorderLocalPlaylistTrack', (_window, params) =>
		library.reorderLocalPlaylistTrack(params),
	)
	handle('library:getBiliFavorites', () => bilibili.getAllFavoriteFolders())
	handle('library:getBiliFavoriteTracks', (_window, params) =>
		bilibili.getFavoriteTracksPage(params.mediaId, params.page),
	)
	handle('library:getBiliCollections', (_window, page) =>
		bilibili.getCollections(page),
	)
	handle('library:getBiliCollectionTracks', (_window, params) =>
		bilibili.getCollectionTracks(params),
	)
	handle('library:getBiliWatchLater', () => bilibili.getWatchLater())
	handle('library:removeBiliWatchLater', (_window, aid) =>
		bilibili.removeWatchLater(aid),
	)
	handle('library:getBiliVideoPages', (_window, bvid) =>
		bilibili.getVideoPages(bvid),
	)
	handle('library:getYtmLibrarySection', (_window, section) =>
		youtube.getLibrarySection(section),
	)
	handle('library:getYtmCollectionDetail', (_window, params) =>
		youtube.getCollectionDetail(params),
	)
	handle('library:getYtmEditablePlaylists', () =>
		youtube.getEditablePlaylists(),
	)
	handle('library:createYtmPlaylist', (_window, params) =>
		youtube.createPlaylist(params),
	)
	handle('library:editYtmPlaylist', (_window, params) =>
		youtube.editPlaylist(params),
	)

	handle('externalImport:importPlaylist', (_window, params) =>
		externalImport.importPlaylist(params),
	)

	handle('window:minimize', (window) => window.minimize())
	handle('window:toggleMaximize', (window) => {
		if (window.isMaximized()) window.unmaximize()
		else window.maximize()

		return window.isMaximized()
	})
	handle('window:close', (window) => window.close())
}
