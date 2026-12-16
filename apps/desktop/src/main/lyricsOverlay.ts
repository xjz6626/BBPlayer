import { join } from 'node:path'

import { app, BrowserWindow, screen } from 'electron'

import {
	overlayConfigChannel,
	overlayPlaybackChannel,
	type OverlayConfig,
	type OverlayPlaybackState,
	type OverlayState,
} from '../shared/ipc'

import type { DesktopStorage } from './storage'

export function loadDesktopRenderer(
	window: BrowserWindow,
	mode?: 'lyrics-overlay',
) {
	const devUrl = process.env.VITE_DEV_SERVER_URL

	if (!app.isPackaged && devUrl) {
		const url = new URL(devUrl)

		if (mode) url.searchParams.set('mode', mode)

		return window.loadURL(url.href)
	}

	return window.loadFile(join(app.getAppPath(), 'dist/renderer/index.html'), {
		query: mode ? { mode } : undefined,
	})
}

export class LyricsOverlay {
	private window: BrowserWindow | null = null
	private playback: OverlayPlaybackState | null = null
	private visible = false

	constructor(
		private readonly storage: DesktopStorage,
		private readonly getMainWindow: () => BrowserWindow | null,
	) {}

	getWindow() {
		return this.window
	}

	getState(): OverlayState {
		return {
			...this.storage.getOverlayPreferences().config,
			visible: this.visible,
		}
	}

	getPlayback() {
		return this.playback
	}

	toggle() {
		return this.setVisible(!this.visible)
	}

	async setVisible(visible: boolean) {
		if (![true, false].includes(visible))
			throw new TypeError('Invalid overlay visibility')

		this.visible = visible

		if (!this.visible) {
			this.window?.hide()
			this.broadcastConfig()

			return this.getState()
		}

		if (!this.window) {
			const window = this.createWindow()

			try {
				await loadDesktopRenderer(window, 'lyrics-overlay')
			} catch (error) {
				if (window.isDestroyed()) return this.getState()
				window.destroy()
				throw error
			}
		}

		if (this.visible && this.window && !this.window.webContents.isLoading())
			this.window.showInactive()

		this.broadcastConfig()

		return this.getState()
	}

	setLocked(locked: boolean) {
		return this.updateConfig({ locked })
	}

	updateConfig(patch: Partial<OverlayConfig>) {
		const config = { ...this.storage.getOverlayPreferences().config, ...patch }

		if (
			!Number.isFinite(config.fontSize) ||
			config.fontSize < 12 ||
			config.fontSize > 96 ||
			!Number.isFinite(config.opacity) ||
			config.opacity < 0.1 ||
			config.opacity > 1 ||
			![true, false].includes(config.locked) ||
			![true, false].includes(config.showTranslation)
		)
			throw new TypeError('Invalid lyrics overlay configuration')

		this.storage.updateOverlayPreferences({ config })
		this.applyLock(config.locked)
		this.broadcastConfig()

		return this.getState()
	}

	pushPlayback(playback: OverlayPlaybackState) {
		this.playback = playback

		if (this.visible)
			this.window?.webContents.send(overlayPlaybackChannel, playback)
	}

	destroy() {
		this.visible = false
		this.playback = null
		this.window?.close()
	}

	private broadcastConfig() {
		const config = this.getState()

		this.window?.webContents.send(overlayConfigChannel, config)
		this.getMainWindow()?.webContents.send(overlayConfigChannel, config)
	}

	private applyLock(locked: boolean) {
		const window = this.window

		if (!window) return

		if (locked) window.setIgnoreMouseEvents(true, { forward: true })
		else window.setIgnoreMouseEvents(false)
		window.setMovable(!locked)
		window.setResizable(!locked)
	}

	private createWindow() {
		const { config, bounds } = this.storage.getOverlayPreferences()
		const main = this.getMainWindow()

		const { workArea } = main
			? screen.getDisplayMatching(main.getBounds())
			: screen.getPrimaryDisplay()

		const saved =
			bounds &&
			screen
				.getAllDisplays()
				.some(
					({ workArea: area }) =>
						bounds.x >= area.x &&
						bounds.x < area.x + area.width - 40 &&
						bounds.y >= area.y &&
						bounds.y < area.y + area.height - 40,
				)

		const width = Math.min(800, workArea.width)

		const window = new BrowserWindow({
			...(saved
				? bounds
				: {
						x: workArea.x + Math.floor((workArea.width - width) / 2),
						y: workArea.y + Math.max(0, workArea.height - 200),
						width,
						height: 150,
					}),
			title: '桌面歌词',
			minWidth: 280,
			minHeight: 100,
			backgroundColor: '#00000000',
			transparent: true,
			frame: false,
			alwaysOnTop: true,
			skipTaskbar: true,
			hasShadow: false,
			show: false,
			webPreferences: {
				preload: join(app.getAppPath(), 'dist/preload/index.cjs'),
				contextIsolation: true,
				nodeIntegration: false,
				sandbox: true,
			},
		})

		this.window = window
		this.applyLock(config.locked)
		window.webContents.on('will-navigate', (event) => event.preventDefault())
		window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))

		let saveTimer: ReturnType<typeof setTimeout> | undefined

		const saveBounds = () => {
			clearTimeout(saveTimer)
			this.storage.updateOverlayPreferences({ bounds: window.getBounds() })
		}

		const scheduleSave = () => {
			clearTimeout(saveTimer)
			saveTimer = setTimeout(saveBounds, 200)
		}

		window.on('move', scheduleSave)
		window.on('resize', scheduleSave)
		window.on('close', saveBounds)
		window.on('closed', () => {
			clearTimeout(saveTimer)
			this.window = null
			this.visible = false
			this.broadcastConfig()
		})

		return window
	}
}
