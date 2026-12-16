import '@/styles/global.css'
import '@/styles/stage-two.css'
import '@/styles/stage-three.css'

import type { DesktopSettings, OverlayState } from '@shared/ipc'
import {
	QueryClient,
	QueryClientProvider,
	useQuery,
} from '@tanstack/react-query'
import { useEffect, useRef, useState, type CSSProperties } from 'react'

import { AddToPlaylistModal } from '@/components/AddToPlaylistModal'
import { BiliPagesModal } from '@/components/BiliPagesModal'
import { FeedStatus } from '@/components/Controls'
import { PlayerBar } from '@/components/PlayerBar'
import { QueueDrawer } from '@/components/QueueDrawer'
import { Sidebar, type DesktopPage } from '@/components/Sidebar'
import { ToastHost } from '@/components/ToastHost'
import { useAudioEngine } from '@/hooks/useAudioEngine'
import { settingsQuery } from '@/hooks/useDesktopData'
import { useOverlayConfig } from '@/hooks/useLyricsOverlay'
import { useLyricsSync } from '@/hooks/useLyricsSync'
import { useRadioActions } from '@/hooks/useTrackActions'
import { DiscoverPage } from '@/pages/DiscoverPage'
import { LibraryPage } from '@/pages/LibraryPage'
import { NowPlayingView } from '@/pages/NowPlayingView'
import { RoamingPage } from '@/pages/RoamingPage'
import { SearchPage } from '@/pages/SearchPage'
import { SettingsPage } from '@/pages/SettingsPage'
import { StatsPage } from '@/pages/StatsPage'
import {
	closeNowPlaying,
	closeTrackModal,
	useDesktopViews,
} from '@/stores/useDesktopViews'
import {
	playerStore,
	usePlayerStore,
	type PlaybackSession,
} from '@/stores/usePlayerStore'
import {
	PLAYBACK_SESSION_KEY,
	parsePlaybackSession,
	trimPlaybackSession,
} from '@/utils/playbackSession'
import {
	DEFAULT_SHORTCUTS,
	formatShortcutCombo,
	isDialogTarget,
	isShortcutAllowedInEditable,
	isShortcutRecorderActive,
	isTextEditableTarget,
	matchDesktopShortcut,
} from '@/utils/shortcuts'
import { ACCENT_PRESETS } from '@/utils/themePresets'

const queryClient = new QueryClient({
	defaultOptions: {
		queries: { staleTime: 60_000, refetchOnWindowFocus: false, retry: false },
	},
})

const SESSION_SAVE_DELAY_MS = 300
const POSITION_SAVE_INTERVAL_MS = 5000

function removeStoredSession() {
	try {
		window.localStorage.removeItem(PLAYBACK_SESSION_KEY)
	} catch {
		// Storage unavailable; nothing to clean up.
	}
}

function readStoredSession(): PlaybackSession | null {
	let raw: string | null

	try {
		raw = window.localStorage.getItem(PLAYBACK_SESSION_KEY)
	} catch {
		return null
	}

	if (raw === null) return null

	const session = parsePlaybackSession(raw)

	if (!session) removeStoredSession()

	return session
}

function writeStoredSession(session: PlaybackSession) {
	const trimmed = trimPlaybackSession(session)

	if (!trimmed) {
		removeStoredSession()

		return
	}

	try {
		window.localStorage.setItem(PLAYBACK_SESSION_KEY, JSON.stringify(trimmed))
	} catch {
		// Quota exceeded or storage unavailable; keep playing without persistence.
	}
}

function persistPlaybackSession() {
	let structuralTimer: number | undefined
	let positionTimer: number | undefined
	let lastSavedAt = Date.now()

	const save = () => {
		window.clearTimeout(structuralTimer)
		window.clearTimeout(positionTimer)
		structuralTimer = undefined
		positionTimer = undefined
		lastSavedAt = Date.now()

		const { queue, currentIndex, currentTime, queueKind } =
			playerStore.getState()

		writeStoredSession({ queue, currentIndex, currentTime, queueKind })
	}

	const unsubscribe = playerStore.subscribe((state, previous) => {
		if (
			state.queue !== previous.queue ||
			state.currentIndex !== previous.currentIndex ||
			state.queueKind !== previous.queueKind
		) {
			window.clearTimeout(structuralTimer)
			structuralTimer = window.setTimeout(save, SESSION_SAVE_DELAY_MS)

			return
		}

		if (
			state.currentTime === previous.currentTime ||
			structuralTimer !== undefined ||
			positionTimer !== undefined
		)
			return

		positionTimer = window.setTimeout(
			save,
			Math.max(0, lastSavedAt + POSITION_SAVE_INTERVAL_MS - Date.now()),
		)
	})

	window.addEventListener('pagehide', save)

	return () => {
		unsubscribe()
		window.removeEventListener('pagehide', save)
		save()
	}
}

function Pages({
	settings,
	page,
	seek,
	overlay,
}: {
	settings: DesktopSettings
	page: DesktopPage
	seek: (time: number) => void
	overlay: OverlayState | null
}) {
	const radio = useRadioActions(settings.radioQueueLength)

	const similar = {
		start: radio.similar.mutate,
		busy: radio.isStartingRadio,
		pendingTrack: radio.similar.isPending ? radio.similar.variables : undefined,
	}

	return (
		<>
			<main
				className='page-scroll'
				hidden={page !== 'discover'}
			>
				<DiscoverPage
					settings={settings}
					radio={radio}
					similar={similar}
				/>
			</main>
			<main
				className='page-scroll'
				hidden={page !== 'search'}
			>
				<SearchPage
					settings={settings}
					similar={similar}
					searchShortcutLabel={formatShortcutCombo(
						settings.shortcuts['focus-search'],
					)}
				/>
			</main>
			<main
				className='page-scroll'
				hidden={page !== 'roaming'}
			>
				<RoamingPage
					settings={settings}
					radio={radio}
					similar={similar}
				/>
			</main>
			<main
				className='page-scroll'
				hidden={page !== 'library'}
			>
				<LibraryPage similar={similar} />
			</main>
			{page === 'stats' && (
				<main className='page-scroll'>
					<StatsPage seek={seek} />
				</main>
			)}
			{page === 'settings' && (
				<main className='page-scroll'>
					<SettingsPage
						settings={settings}
						overlay={overlay}
					/>
				</main>
			)}
		</>
	)
}

interface AmbientStyle extends CSSProperties {
	'--accent-r': number
	'--accent-g': number
	'--accent-b': number
}

function TrackModals() {
	const modal = useDesktopViews((state) => state.trackModal)

	if (modal?.kind === 'playlist')
		return (
			<AddToPlaylistModal
				tracks={modal.tracks}
				localOnly={modal.localOnly}
				onClose={closeTrackModal}
			/>
		)

	if (modal?.kind === 'pages')
		return (
			<BiliPagesModal
				key={modal.bvid}
				bvid={modal.bvid}
				onClose={closeTrackModal}
			/>
		)

	return null
}

function Desktop() {
	const [page, setPage] = useState<DesktopPage>('discover')
	const { data: settings, isPending, error, refetch } = useQuery(settingsQuery)
	const hydrated = useRef(false)
	const sessionRestored = useRef(false)
	const coverRgb = usePlayerStore((state) => state.accentRgb)
	const settingsReady = settings !== undefined

	const { r, g, b } =
		ACCENT_PRESETS[settings?.accentPreset ?? 'cover'].rgb ?? coverRgb

	const { seek, seekRelative, restartTrack, flushBeforeQuit } = useAudioEngine()
	const overlay = useOverlayConfig()

	const showingNowPlaying = useDesktopViews(
		(state) => state.nowPlaying !== null,
	)

	useLyricsSync(overlay?.visible ?? false)

	const style: AmbientStyle = {
		'--accent-r': r,
		'--accent-g': g,
		'--accent-b': b,
	}

	useEffect(() => {
		if (settings && !hydrated.current) {
			hydrated.current = true
			playerStore.getState().hydrateSettings(settings)
		}
	}, [settings])

	// Runs after the hydration effect above, so settings are applied first.
	useEffect(() => {
		if (!settingsReady) return undefined

		if (!sessionRestored.current) {
			sessionRestored.current = true
			const session = readStoredSession()

			if (session && !playerStore.getState().queue.length)
				playerStore.getState().restoreSession(session)
		}

		return persistPlaybackSession()
	}, [settingsReady])

	useEffect(() => {
		let preparingQuit = false

		return window.vvplayer.window.onPrepareQuit(() => {
			if (preparingQuit) return

			preparingQuit = true

			// Before restoreSession runs the store is still empty, so writing it would
			// erase the previously persisted session.
			if (sessionRestored.current) {
				const { queue, currentIndex, currentTime, queueKind } =
					playerStore.getState()

				writeStoredSession({ queue, currentIndex, currentTime, queueKind })
			}

			void (async () => {
				try {
					await flushBeforeQuit()
				} finally {
					preparingQuit = false
					window.vvplayer.window.confirmQuitReady()
				}
			})()
		})
	}, [flushBeforeQuit])

	useEffect(() => {
		function onKeyDown(event: KeyboardEvent) {
			if (isShortcutRecorderActive(event.target)) return

			const action = matchDesktopShortcut(
				event,
				settings?.shortcuts ?? DEFAULT_SHORTCUTS,
			)

			if (
				!action ||
				useDesktopViews.getState().trackModal !== null ||
				isDialogTarget(event.target)
			)
				return

			// 无修饰键或仅 Shift 的自定义快捷键不得劫持文本框内的输入
			if (
				(action === 'focus-search' || action === 'toggle-queue') &&
				isTextEditableTarget(event.target) &&
				!isShortcutAllowedInEditable(event)
			)
				return

			if (action === 'focus-search') {
				event.preventDefault()
				closeNowPlaying()
				setPage('search')
				window.requestAnimationFrame(() => {
					const input = document.getElementById('desktop-search-input')

					if (input instanceof HTMLInputElement) {
						input.focus()
						input.select()
					}
				})

				return
			}

			if (action === 'toggle-queue') {
				event.preventDefault()
				playerStore.getState().toggleQueue()

				return
			}

			if (action !== 'escape') return

			if (useDesktopViews.getState().nowPlaying !== null) {
				event.preventDefault()
				closeNowPlaying()
			} else if (playerStore.getState().isQueueOpen) {
				event.preventDefault()
				playerStore.getState().toggleQueue()
			}
		}

		window.addEventListener('keydown', onKeyDown)

		return () => window.removeEventListener('keydown', onKeyDown)
	}, [settings?.shortcuts])

	return (
		<div
			className='desktop-shell'
			data-theme={settings?.themeMode ?? 'aurora-dark'}
			style={style}
		>
			<Sidebar
				page={page}
				onNavigate={(destination) => {
					closeNowPlaying()
					setPage(destination)
				}}
			/>
			<div className='workspace'>
				<div
					className='workspace-pages'
					inert={showingNowPlaying}
				>
					{settings ? (
						<Pages
							settings={settings}
							page={page}
							seek={seek}
							overlay={overlay}
						/>
					) : (
						<FeedStatus
							busy={isPending}
							error={error}
							onRetry={() => void refetch()}
							empty={false}
							emptyMessage=''
						/>
					)}
				</div>
				<QueueDrawer />
				<NowPlayingView
					seek={seek}
					seekRelative={seekRelative}
					restartTrack={restartTrack}
					overlay={overlay}
				/>
			</div>
			{settings && (
				<PlayerBar
					seek={seek}
					overlay={overlay}
				/>
			)}
			<TrackModals />
			<ToastHost />
		</div>
	)
}

export function App() {
	return (
		<QueryClientProvider client={queryClient}>
			<Desktop />
		</QueryClientProvider>
	)
}
