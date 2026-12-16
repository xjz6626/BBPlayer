import { join } from 'node:path'

import {
	app,
	BrowserWindow,
	globalShortcut,
	ipcMain,
	type IpcMainEvent,
	screen,
} from 'electron'

import {
	mediaControlChannel,
	prepareQuitChannel,
	quitReadyChannel,
	type MediaControlAction,
} from '../shared/ipc'

import { DesktopAuth } from './auth'
import { DesktopBackup } from './backup'
import { BilibiliClient, getBilibiliNavProfile } from './bilibili'
import { CommentsService } from './comments'
import { ExternalImportService } from './externalImport'
import { registerIpc } from './ipc'
import { LocalLibrary } from './library'
import { createLogger, type Logger } from './logger'
import { LyricsService } from './lyrics'
import { LyricsOverlay, loadDesktopRenderer } from './lyricsOverlay'
import { OfflineCache } from './offlineCache'
import { MediaProxy } from './proxy'
import { DesktopServices } from './services'
import { PlayStats } from './stats'
import { DesktopStorage, resolveDataDirectory } from './storage'
import type { StreamKey } from './streamKey'
import { DesktopTray } from './tray'
import { WebDavBackups } from './webdav'
import {
	MIN_WINDOW_HEIGHT,
	MIN_WINDOW_WIDTH,
	resolveWindowBounds,
} from './windowBounds'
import { getYouTubeAccountProfile, YouTubeClient } from './youtube'

const MEDIA_SHORTCUTS: ReadonlyArray<[string, MediaControlAction]> = [
	['MediaPlayPause', 'play-pause'],
	['MediaNextTrack', 'next'],
	['MediaPreviousTrack', 'prev'],
]

const WINDOW_STATE_SAVE_DELAY_MS = 300
const QUIT_FLUSH_TIMEOUT_MS = 1500

let mainWindow: BrowserWindow | null = null
let log: Logger | undefined
let tray: DesktopTray | null = null
let isQuitting = false
let activeOverlay: LyricsOverlay | null = null
let activeStorage: DesktopStorage | null = null

function trackWindowState(window: BrowserWindow, storage: DesktopStorage) {
	let timer: NodeJS.Timeout | undefined

	function persist() {
		clearTimeout(timer)
		timer = undefined

		if (window.isDestroyed()) return

		try {
			storage.setMainWindowState({
				bounds: window.getNormalBounds(),
				maximized: window.isMaximized(),
			})
		} catch (error) {
			log?.(
				'warn',
				'window_state_save_failed',
				error instanceof Error ? error.message : String(error),
			)
		}
	}

	function schedulePersist() {
		clearTimeout(timer)
		timer = setTimeout(persist, WINDOW_STATE_SAVE_DELAY_MS)
	}

	window.on('resize', schedulePersist)
	window.on('move', schedulePersist)
	window.on('maximize', persist)
	window.on('unmaximize', persist)
	window.on('closed', () => clearTimeout(timer))

	return persist
}

async function openWindow(overlay: LyricsOverlay, storage: DesktopStorage) {
	const appPath = app.getAppPath()

	const icon = join(appPath, 'dist/icon.png')
	const saved = storage.getMainWindowState()

	const bounds = resolveWindowBounds(
		saved.bounds,
		screen.getAllDisplays().map((display) => display.workArea),
	)

	const window = new BrowserWindow({
		title: 'VVPlayer',
		width: bounds.width,
		height: bounds.height,
		x: bounds.x,
		y: bounds.y,
		minWidth: MIN_WINDOW_WIDTH,
		minHeight: MIN_WINDOW_HEIGHT,
		autoHideMenuBar: true,
		backgroundColor: '#090d16',
		icon,
		webPreferences: {
			preload: join(appPath, 'dist/preload/index.cjs'),
			contextIsolation: true,
			nodeIntegration: false,
			sandbox: true,
		},
	})

	if (saved.maximized) window.maximize()

	mainWindow = window

	const persistWindowState = trackWindowState(window, storage)

	let flushComplete = false
	let flushingQuit = false
	let quitFlushTimer: NodeJS.Timeout | undefined
	let quitReadyListener: ((senderEvent: IpcMainEvent) => void) | undefined

	function clearQuitFlush() {
		clearTimeout(quitFlushTimer)
		quitFlushTimer = undefined

		if (quitReadyListener)
			ipcMain.removeListener(quitReadyChannel, quitReadyListener)

		quitReadyListener = undefined
	}

	function finishQuit() {
		clearQuitFlush()
		flushingQuit = false
		flushComplete = true

		if (!window.isDestroyed()) window.close()
	}

	window.on('close', (event) => {
		persistWindowState()

		if (
			!isQuitting &&
			storage.getSettings().closeToTray &&
			tray?.isAvailable()
		) {
			event.preventDefault()
			window.hide()

			return
		}

		const { webContents } = window

		if (
			flushComplete ||
			webContents.isDestroyed() ||
			webContents.isCrashed() ||
			webContents.isLoading()
		)
			return

		event.preventDefault()

		if (flushingQuit) return

		flushingQuit = true
		quitReadyListener = (senderEvent) => {
			if (senderEvent.sender === webContents) finishQuit()
		}

		ipcMain.on(quitReadyChannel, quitReadyListener)
		quitFlushTimer = setTimeout(finishQuit, QUIT_FLUSH_TIMEOUT_MS)
		webContents.send(prepareQuitChannel)
	})
	window.on('closed', () => {
		clearQuitFlush()
		mainWindow = null
		overlay.destroy()
	})
	window.webContents.on('will-navigate', (event) => event.preventDefault())
	window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
	await loadDesktopRenderer(window)
}

function showMainWindow() {
	if (mainWindow && !mainWindow.isDestroyed()) {
		if (mainWindow.isMinimized()) mainWindow.restore()

		mainWindow.show()
		mainWindow.focus()

		return
	}

	if (activeOverlay && activeStorage)
		openWindow(activeOverlay, activeStorage).catch(startupFailed)
}

function registerMediaShortcuts(logger: Logger) {
	for (const [key, action] of MEDIA_SHORTCUTS) {
		const registered = globalShortcut.register(key, () => {
			mainWindow?.webContents.send(mediaControlChannel, action)
		})

		if (!registered) logger('warn', 'media_shortcut_unavailable', key)
	}
}

function startupFailed(error: Error | string) {
	const message = error instanceof Error ? error.message : error

	if (log) log('error', 'startup_failed', message)
	else
		process.stderr.write(
			JSON.stringify({
				level: 'error',
				event: 'startup_failed',
				detail: message,
			}) + '\n',
		)
	app.exit(1)
}

async function start(directory: string) {
	log = createLogger(directory)
	const storage = new DesktopStorage(directory)

	const auth = new DesktopAuth(
		directory,
		log,
		getBilibiliNavProfile,
		getYouTubeAccountProfile,
	)

	const bilibili = new BilibiliClient(auth, storage, log)
	const youtube = new YouTubeClient(auth, log)

	const resolveUpstream = ({ source, id, cid }: StreamKey) =>
		source === 'bilibili'
			? bilibili.getAudioStreamUrl(id, cid)
			: youtube.getAudioStreamUrl(id)

	const cache = new OfflineCache(directory, resolveUpstream)
	const proxy = new MediaProxy(resolveUpstream, cache, log)
	const stats = new PlayStats(storage)
	const backup = new DesktopBackup(storage, auth)
	const webdav = new WebDavBackups(directory, backup)
	const services = new DesktopServices(auth, bilibili, youtube, storage, log)
	const lyrics = new LyricsService(storage, youtube, log)
	const overlay = new LyricsOverlay(storage, () => mainWindow)
	const comments = new CommentsService(bilibili, youtube)
	const library = new LocalLibrary(storage)
	const externalImport = new ExternalImportService(library, bilibili, youtube)

	await proxy.start()
	app.on('will-quit', () => {
		globalShortcut.unregisterAll()
		proxy.stop()
		tray?.destroy()
		tray = null
	})
	registerIpc(
		() => mainWindow,
		auth,
		storage,
		bilibili,
		youtube,
		proxy,
		services,
		lyrics,
		overlay,
		comments,
		library,
		externalImport,
		{ cache, stats, backup, webdav },
	)
	registerMediaShortcuts(log)

	tray = new DesktopTray({
		iconPath: join(app.getAppPath(), 'dist/icon.png'),
		getMainWindow: () => mainWindow,
		showMainWindow,
		onMediaControl: (action) => {
			mainWindow?.webContents.send(mediaControlChannel, action)
		},
		toggleOverlay: async () => {
			await overlay.toggle()
		},
		onQuit: () => {
			isQuitting = true
			app.quit()
		},
		log,
	})
	tray.start()

	activeOverlay = overlay
	activeStorage = storage
	await openWindow(overlay, storage)
	app.on('activate', () => showMainWindow())
}

async function launch() {
	let portableDirectory: string | undefined

	if (
		app.isPackaged &&
		(process.platform === 'win32' || process.platform === 'linux')
	) {
		portableDirectory = resolveDataDirectory()
		app.setPath('userData', portableDirectory)
		app.setPath('sessionData', portableDirectory)
	}

	if (!app.requestSingleInstanceLock()) {
		app.quit()

		return
	}

	app.on('before-quit', () => {
		isQuitting = true
	})
	app.on('second-instance', () => showMainWindow())
	app.on('window-all-closed', () => {
		if (process.platform !== 'darwin') app.quit()
	})
	await app.whenReady()
	await start(portableDirectory ?? resolveDataDirectory())
}

void launch().catch(startupFailed)
