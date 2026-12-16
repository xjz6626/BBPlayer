import type { UnifiedTrack } from '@bbplayer/vv-core'
import type { DesktopSettings, MediaControlAction } from '@shared/ipc'
import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef } from 'react'

import { settingsQuery } from '@/hooks/useDesktopData'
import { resumePositionsQuery, statsKey } from '@/hooks/useListeningData'
import { selectCurrentTrack, playerStore } from '@/stores/usePlayerStore'
import { extractCoverColor } from '@/utils/coverColor'
import { errorMessage, formatDuration, getImageProxyUrl } from '@/utils/format'
import { classifyPlaybackError } from '@/utils/playbackError'
import {
	DEFAULT_SHORTCUTS,
	isEditableOrInteractiveTarget,
	isShortcutRecorderActive,
	matchDesktopShortcut,
} from '@/utils/shortcuts'

interface ListeningSession {
	track: UnifiedTrack
	startedAt: number | null
	listenedSec: number
	played: boolean
	hasResumePosition: boolean
	lastSavedAt: number
	lastSavedPosition: number | null
}

export function useAudioEngine() {
	const queryClient = useQueryClient()
	const seekRef = useRef<(time: number) => void>(null)
	const flushRef = useRef<() => Promise<void>>(null)

	useEffect(() => {
		const audio = new Audio()
		audio.preload = 'metadata'

		const { getState, setState, subscribe } = playerStore
		const { player, podcast, stats, window: desktopWindow } = window.vvplayer
		const pendingWrites = new Set<Promise<void>>()
		let mounted = true
		let loadedId: number | undefined

		let pendingSeek:
			| { playbackId: number; time: number; automatic?: boolean }
			| undefined

		let playAttempt = 0
		let session: ListeningSession | undefined
		let seekRequested = false
		// True between 'waiting'/'loadstart' and the next settled media event.
		let isBuffering = false

		const mediaSession =
			'mediaSession' in navigator ? navigator.mediaSession : undefined

		function syncMediaMetadata(
			track: UnifiedTrack | undefined,
			artworkUrl: string | null,
		) {
			if (!mediaSession) return

			if (!track) {
				mediaSession.metadata = null
				mediaSession.playbackState = 'none'

				return
			}

			mediaSession.metadata = new MediaMetadata({
				title: track.title,
				artist: track.artistName,
				album: track.source === 'bilibili' ? 'Bilibili' : 'YouTube Music',
				artwork: artworkUrl ? [{ src: artworkUrl }] : [],
			})
		}

		function clearMediaSessionPosition() {
			try {
				// Calling without arguments clears the OS media progress bar.
				mediaSession?.setPositionState()
			} catch {
				// Platform rejected clearing position state; nothing else to reset.
			}
		}

		function syncMediaSessionPlayback() {
			if (!mediaSession) return

			const state = getState()

			if (!selectCurrentTrack(state)) {
				mediaSession.playbackState = 'none'
				clearMediaSessionPosition()

				return
			}

			// Mirror the element so loading, stalled or failed streams never report 'playing'.
			const isAudioPlaying =
				!audio.paused &&
				!audio.ended &&
				!isBuffering &&
				loadedId === state.playbackId

			mediaSession.playbackState = isAudioPlaying ? 'playing' : 'paused'

			const { duration, currentTime, playbackRate } = state

			if (
				duration > 0 &&
				Number.isFinite(duration) &&
				Number.isFinite(currentTime) &&
				currentTime >= 0 &&
				currentTime <= duration &&
				playbackRate > 0
			)
				mediaSession.setPositionState({
					duration,
					playbackRate,
					position: currentTime,
				})
		}

		function settings(): DesktopSettings | undefined {
			return queryClient.getQueryData(settingsQuery.queryKey)
		}

		function stopListening() {
			if (!session || session.startedAt === null) return
			session.listenedSec += (performance.now() - session.startedAt) / 1000
			session.startedAt = null
		}

		function reportPersistenceError(label: string, error: Error) {
			if (mounted)
				getState().pushToast(label + ' · ' + errorMessage(error), 'error')
		}

		function trackPendingWrite(write: Promise<void>) {
			pendingWrites.add(write)
			void write.finally(() => pendingWrites.delete(write))

			return write
		}

		function flushListening(minimum: number): Promise<void> {
			stopListening()

			if (!session || session.listenedSec <= 0 || session.listenedSec < minimum)
				return Promise.resolve()

			const { track, listenedSec } = session
			session.listenedSec = 0

			const write = stats.recordPlayDuration({ track, listenedSec }).then(
				() => {
					void queryClient.invalidateQueries({ queryKey: statsKey })
				},
				(error: Error) => reportPersistenceError('听歌统计保存失败', error),
			)

			return trackPendingWrite(write)
		}

		function saveProgress(): Promise<void> {
			if (!session?.played || !Number.isFinite(audio.duration))
				return Promise.resolve()

			const durationSec = audio.duration
			const positionSec = audio.ended ? durationSec : audio.currentTime
			const minimum = settings()?.podcastMinDurationSec ?? 600

			if (
				(!session.hasResumePosition && durationSec < minimum) ||
				positionSec === session.lastSavedPosition
			)
				return Promise.resolve()

			session.lastSavedAt = performance.now()
			session.lastSavedPosition = positionSec
			const current = session

			const write = podcast
				.saveResumePosition({
					track: current.track,
					positionSec,
					durationSec,
					isPodcast: current.hasResumePosition || durationSec >= minimum,
				})
				.then(
					() => {
						current.hasResumePosition = positionSec < durationSec - 10

						void queryClient.invalidateQueries({
							queryKey: resumePositionsQuery.queryKey,
						})
					},
					(error: Error) => {
						if (current.lastSavedPosition === positionSec)
							current.lastSavedPosition = null
						reportPersistenceError('播客进度保存失败', error)
					},
				)

			return trackPendingWrite(write)
		}

		function isCurrent(id: number) {
			return mounted && id === getState().playbackId
		}

		function reportError(message: string) {
			const track = selectCurrentTrack(getState())

			setState({
				isPlaying: false,
				isLoadingStream: false,
				streamError: message,
			})

			if (!track) {
				getState().pushToast('播放失败 · ' + message, 'error')

				return
			}

			const guidance = classifyPlaybackError(track.source, message)
			getState().pushToast(
				guidance.summary + ' · ' + guidance.actionHint,
				'error',
			)
		}

		function syncPlayback() {
			const { playbackId, isPlaying, streamError } = getState()
			const attempt = ++playAttempt

			if (!isPlaying) {
				audio.pause()
				void flushListening(3)
				void saveProgress()

				return
			}

			if (
				loadedId !== playbackId ||
				streamError ||
				audio.readyState < HTMLMediaElement.HAVE_METADATA
			)
				return

			void audio.play().catch((error: DOMException) => {
				if (isCurrent(playbackId) && attempt === playAttempt)
					reportError(errorMessage(error))
			})
		}

		function syncOutput() {
			const { volume, isMuted, playbackRate } = getState()
			audio.volume = volume
			audio.muted = isMuted
			audio.playbackRate = playbackRate
			audio.defaultPlaybackRate = playbackRate
		}

		function loadSelection() {
			const state = getState()
			const id = state.playbackId
			const track = selectCurrentTrack(state)
			const restoredTime = state.currentTime

			void flushListening(0)
			void saveProgress()
			session = undefined
			loadedId = undefined
			pendingSeek = undefined
			seekRequested = false
			isBuffering = false
			audio.pause()

			if (audio.hasAttribute('src')) {
				audio.removeAttribute('src')
				audio.load()
			}

			syncMediaMetadata(track, null)

			if (!track) {
				// A cleared queue must not leave a stale progress bar in the OS controls.
				syncMediaSessionPlayback()

				return
			}

			const current: ListeningSession = {
				track,
				startedAt: null,
				listenedSec: 0,
				played: false,
				hasResumePosition: false,
				lastSavedAt: 0,
				lastSavedPosition: null,
			}

			session = current

			const resume = podcast
				.getResumePosition(track.uniqueKey)
				.catch((error: Error) => {
					if (isCurrent(id)) reportPersistenceError('播客进度读取失败', error)

					return null
				})

			void getImageProxyUrl(track.coverUrl)
				.catch(() => null)
				.then((artworkUrl) => {
					if (isCurrent(id)) syncMediaMetadata(track, artworkUrl)

					return extractCoverColor(artworkUrl)
				})
				.then((accentRgb) => {
					if (isCurrent(id)) setState({ accentRgb })
				})

			void Promise.all([player.resolveStreamUrl(track), resume]).then(
				([{ url, duration }, saved]) => {
					if (!isCurrent(id)) return

					current.hasResumePosition = saved !== null
					current.lastSavedPosition = saved?.positionSec ?? null
					loadedId = id
					audio.src = url
					syncOutput()
					setState({
						duration: duration > 0 ? duration : track.duration,
						isLoadingStream: false,
					})
					const position = saved?.positionSec

					if (!seekRequested && restoredTime > 0) {
						pendingSeek = { playbackId: id, time: restoredTime }
					} else if (
						!seekRequested &&
						settings()?.podcastAutoResume &&
						position !== undefined
					) {
						pendingSeek = { playbackId: id, time: position, automatic: true }
					}
				},
				(error: Error) => {
					if (isCurrent(id)) reportError(errorMessage(error))
				},
			)
		}

		audio.addEventListener('timeupdate', () => {
			if (loadedId !== getState().playbackId) return
			setState({ currentTime: audio.currentTime })

			if (
				session?.startedAt != null &&
				performance.now() - session.lastSavedAt >= 5000
			)
				void saveProgress()
		})

		audio.addEventListener('durationchange', () => {
			if (loadedId === getState().playbackId && Number.isFinite(audio.duration))
				setState({ duration: audio.duration })
		})

		audio.addEventListener('waiting', () => {
			isBuffering = true
			stopListening()
			syncMediaSessionPlayback()
		})

		audio.addEventListener('loadstart', () => {
			isBuffering = true
		})

		audio.addEventListener('seeking', stopListening)

		function startListening() {
			if (
				!session ||
				loadedId !== getState().playbackId ||
				audio.paused ||
				audio.seeking
			)
				return

			session.startedAt ??= performance.now()

			if (session.played) return

			session.played = true
			session.lastSavedAt = session.startedAt
			void player
				.recordHistory(session.track)
				.catch((error: Error) =>
					reportPersistenceError('历史记录保存失败', error),
				)
		}

		audio.addEventListener('playing', startListening)
		audio.addEventListener('seeked', () => {
			if (audio.readyState >= HTMLMediaElement.HAVE_FUTURE_DATA)
				startListening()
		})
		audio.addEventListener('ended', () => {
			if (loadedId === getState().playbackId && audio.ended)
				getState().onEnded()
		})

		audio.addEventListener('error', () => {
			const { playbackId, streamError } = getState()

			if (loadedId === playbackId && audio.error && !streamError)
				reportError(audio.error.message || '音频无法加载')
		})

		function applySeek(time: number) {
			const duration = audio.duration

			const currentTime = Math.max(
				0,
				Number.isFinite(duration) ? Math.min(time, duration) : time,
			)

			if (audio.currentTime !== currentTime) {
				stopListening()
				audio.currentTime = currentTime
			}

			setState({ currentTime })
		}

		audio.addEventListener('loadedmetadata', () => {
			if (loadedId !== getState().playbackId) return

			const request = pendingSeek
			pendingSeek = undefined

			if (request?.playbackId === loadedId) {
				const { time, automatic } = request

				const duration = Number.isFinite(audio.duration)
					? audio.duration
					: getState().duration

				if (!automatic || (time > 5 && time < duration - 10)) {
					applySeek(time)

					if (automatic)
						getState().pushToast(`已从 ${formatDuration(time)} 继续播客进度`)
				}
			}

			syncPlayback()
		})

		// Cleared before the MediaSession sync below runs for the same event.
		for (const settledEvent of [
			'playing',
			'canplay',
			'pause',
			'ended',
			'error',
		] as const)
			audio.addEventListener(settledEvent, () => {
				isBuffering = false
			})

		// Registered after the handlers above so MediaSession reads the settled element state.
		// 'waiting' syncs from its own handler once isBuffering is set.
		for (const eventName of [
			'playing',
			'pause',
			'ended',
			'loadedmetadata',
			'seeked',
			'error',
		] as const)
			audio.addEventListener(eventName, syncMediaSessionPlayback)

		seekRef.current = (time) => {
			const state = getState()
			const { playbackId, streamError } = state

			if (streamError || !selectCurrentTrack(state)) return
			seekRequested = true

			if (
				loadedId !== playbackId ||
				audio.readyState < HTMLMediaElement.HAVE_METADATA
			) {
				pendingSeek = { playbackId, time }

				return
			}

			applySeek(time)
		}

		flushRef.current = async () => {
			await Promise.allSettled([
				flushListening(0),
				saveProgress(),
				...pendingWrites,
			])
		}

		const unsubscribe = subscribe((state, previous) => {
			if (state.playbackId !== previous.playbackId) loadSelection()
			else if (state.isPlaying !== previous.isPlaying) syncPlayback()

			if (
				state.playbackId !== previous.playbackId ||
				state.isPlaying !== previous.isPlaying ||
				state.currentTime !== previous.currentTime ||
				state.duration !== previous.duration ||
				state.playbackRate !== previous.playbackRate
			)
				syncMediaSessionPlayback()

			if (
				state.volume !== previous.volume ||
				state.isMuted !== previous.isMuted ||
				state.playbackRate !== previous.playbackRate
			)
				syncOutput()
		})

		const handleMediaControl = (action: MediaControlAction) => {
			const { togglePlay, next, prev } = getState()
			const controls = { 'play-pause': togglePlay, next, prev }
			controls[action]()
		}

		function onKeyDown(event: KeyboardEvent) {
			if (isShortcutRecorderActive(event.target)) return

			const action = matchDesktopShortcut(
				event,
				settings()?.shortcuts ?? DEFAULT_SHORTCUTS,
			)

			if (!action || isEditableOrInteractiveTarget(event.target)) return

			const state = getState()

			if (action === 'play-pause' || action === 'prev' || action === 'next') {
				if (!state.queue.length) return
				event.preventDefault()
				handleMediaControl(action)

				return
			}

			if (action === 'seek-back' || action === 'seek-forward') {
				if (!selectCurrentTrack(state) || state.streamError) return
				event.preventDefault()
				const delta = action === 'seek-back' ? -5 : 5
				seekRef.current?.(state.currentTime + delta)

				return
			}

			if (action === 'volume-up' || action === 'volume-down') {
				event.preventDefault()
				const delta = action === 'volume-up' ? 0.05 : -0.05
				const volume = Math.round((state.volume + delta) * 100) / 100
				state.setVolume(Math.min(1, Math.max(0, volume)))

				return
			}

			if (action === 'mute') {
				event.preventDefault()
				state.toggleMute()
			}
		}

		const unsubscribeMedia = desktopWindow.onMediaControl(handleMediaControl)

		function seekMediaSessionBy(delta: number) {
			seekRef.current?.(getState().currentTime + delta)
		}

		const mediaSessionActions: ReadonlyArray<
			[MediaSessionAction, MediaSessionActionHandler]
		> = [
			[
				'play',
				() => {
					const state = getState()

					if (!state.isPlaying && state.queue.length) state.togglePlay()
				},
			],
			[
				'pause',
				() => {
					const state = getState()

					if (state.isPlaying) state.togglePlay()
				},
			],
			['previoustrack', () => getState().prev()],
			['nexttrack', () => getState().next()],
			[
				'seekbackward',
				(details) => seekMediaSessionBy(-(details.seekOffset ?? 10)),
			],
			[
				'seekforward',
				(details) => seekMediaSessionBy(details.seekOffset ?? 10),
			],
			[
				'seekto',
				(details) => {
					if (details.seekTime !== undefined)
						seekRef.current?.(details.seekTime)
				},
			],
		]

		for (const [action, handler] of mediaSessionActions)
			mediaSession?.setActionHandler(action, handler)

		window.addEventListener('keydown', onKeyDown)
		syncOutput()
		loadSelection()
		syncMediaSessionPlayback()

		return () => {
			void flushListening(0)
			void saveProgress()
			mounted = false
			loadedId = undefined
			seekRef.current = null
			flushRef.current = null
			unsubscribe()
			unsubscribeMedia()

			if (mediaSession) {
				for (const [action] of mediaSessionActions)
					mediaSession.setActionHandler(action, null)

				mediaSession.metadata = null
				mediaSession.playbackState = 'none'
			}

			window.removeEventListener('keydown', onKeyDown)
			audio.pause()
			audio.removeAttribute('src')
			audio.load()
		}
	}, [queryClient])

	const seek = useCallback((time: number) => seekRef.current?.(time), [])

	const seekRelative = useCallback(
		(deltaSec: number) => seek(playerStore.getState().currentTime + deltaSec),
		[seek],
	)

	const restartTrack = useCallback(() => {
		const state = playerStore.getState()
		const track = selectCurrentTrack(state)

		if (!track) return
		state.playTrack(track)
		seek(0)
	}, [seek])

	const flushBeforeQuit = useCallback(
		() => flushRef.current?.() ?? Promise.resolve(),
		[],
	)

	return { seek, seekRelative, restartTrack, flushBeforeQuit }
}
