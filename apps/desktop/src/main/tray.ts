import { Menu, nativeImage, Tray, type BrowserWindow } from 'electron'

import type { MediaControlAction } from '../shared/ipc'

import type { Logger } from './logger'

const TRAY_ICON_SIZE = 20

interface DesktopTrayOptions {
	iconPath: string
	getMainWindow: () => BrowserWindow | null
	showMainWindow: () => void
	onMediaControl: (action: MediaControlAction) => void
	toggleOverlay: () => Promise<void> | void
	onQuit: () => void
	log: Logger
}

export class DesktopTray {
	private tray: Tray | null = null

	constructor(private readonly options: DesktopTrayOptions) {}

	start() {
		if (this.isAvailable()) return

		const tray = this.createTray()

		if (!tray) return

		tray.setToolTip('VVPlayer')
		tray.on('click', () => this.handleIconClick())
		this.tray = tray
		this.refreshMenu()
	}

	isAvailable(): boolean {
		return this.tray !== null && !this.tray.isDestroyed()
	}

	refreshMenu() {
		const { tray } = this

		if (!tray || tray.isDestroyed()) return

		tray.setContextMenu(
			Menu.buildFromTemplate([
				{
					label: '显示 / 隐藏主窗口',
					click: () => this.toggleMainWindow(),
				},
				{ type: 'separator' },
				{
					label: '播放 / 暂停',
					click: () => this.options.onMediaControl('play-pause'),
				},
				{
					label: '上一首',
					click: () => this.options.onMediaControl('prev'),
				},
				{
					label: '下一首',
					click: () => this.options.onMediaControl('next'),
				},
				{ type: 'separator' },
				{
					label: '切换桌面悬浮词',
					click: () => this.toggleOverlay(),
				},
				{ type: 'separator' },
				{
					label: '退出 VVPlayer',
					click: () => this.options.onQuit(),
				},
			]),
		)
	}

	destroy() {
		if (this.tray && !this.tray.isDestroyed()) this.tray.destroy()

		this.tray = null
	}

	private createTray() {
		const icon = nativeImage.createFromPath(this.options.iconPath)

		if (icon.isEmpty())
			this.options.log('warn', 'tray_icon_missing', this.options.iconPath)

		const image = icon.isEmpty()
			? icon
			: icon.resize({ width: TRAY_ICON_SIZE, height: TRAY_ICON_SIZE })

		try {
			return new Tray(image)
		} catch (error) {
			this.options.log(
				'warn',
				'tray_unavailable',
				error instanceof Error ? error.message : String(error),
			)

			return null
		}
	}

	private getLiveMainWindow() {
		const mainWindow = this.options.getMainWindow()

		return mainWindow && !mainWindow.isDestroyed() ? mainWindow : null
	}

	private handleIconClick() {
		const mainWindow = this.getLiveMainWindow()

		if (
			mainWindow?.isVisible() &&
			!mainWindow.isMinimized() &&
			mainWindow.isFocused()
		) {
			mainWindow.hide()

			return
		}

		this.options.showMainWindow()
	}

	private toggleMainWindow() {
		const mainWindow = this.getLiveMainWindow()

		if (mainWindow?.isVisible() && !mainWindow.isMinimized()) {
			mainWindow.hide()

			return
		}

		this.options.showMainWindow()
	}

	private toggleOverlay() {
		Promise.resolve()
			.then(() => this.options.toggleOverlay())
			.catch((error) => {
				this.options.log(
					'warn',
					'tray_overlay_toggle_failed',
					error instanceof Error ? error.message : String(error),
				)
			})
	}
}
