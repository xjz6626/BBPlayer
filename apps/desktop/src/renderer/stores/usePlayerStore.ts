import type { UnifiedTrack } from '@bbplayer/vv-core'
import type { DesktopSettings, RepeatMode } from '@shared/ipc'
import { createStore, useStore } from 'zustand'

import { DEFAULT_ACCENT, type AccentRgb } from '@/utils/coverColor'
import { distinctTracks, errorMessage } from '@/utils/format'

export const PLAYBACK_RATES = [0.5, 0.75, 1, 1.25, 1.5, 2] as const

type PlaybackRate = (typeof PLAYBACK_RATES)[number]

export type QueueKind = 'tracks' | 'roaming' | 'similar'

type ToastKind = 'info' | 'success' | 'error'

interface Toast {
	id: number
	message: string
	kind: ToastKind
}

export interface PlaybackSession {
	queue: UnifiedTrack[]
	currentIndex: number
	currentTime: number
	queueKind?: QueueKind
}

interface PlayerState {
	queue: UnifiedTrack[]
	queueKind: QueueKind
	currentIndex: number
	playbackId: number
	isPlaying: boolean
	currentTime: number
	duration: number
	volume: number
	isMuted: boolean
	playbackRate: PlaybackRate
	repeatMode: RepeatMode
	isLoadingStream: boolean
	streamError: string | null
	accentRgb: AccentRgb
	isQueueOpen: boolean
	toasts: Toast[]
	/** uniqueKeys played before the current track in shuffle mode, newest last. */
	shuffleHistory: string[]
	/** uniqueKeys not yet played in the current shuffle cycle. */
	shuffleRemaining: string[]
	/** uniqueKeys queued via "Play Next", highest priority first. */
	upNextKeys: string[]
	hydrateSettings: (settings: DesktopSettings) => void
	playTrack: (track: UnifiedTrack) => void
	playQueue: (tracks: UnifiedTrack[], kind?: QueueKind) => void
	restoreSession: (session: PlaybackSession) => void
	playIndex: (index: number) => void
	appendToQueue: (track: UnifiedTrack) => void
	playNext: (track: UnifiedTrack) => void
	moveInQueue: (fromIndex: number, toIndex: number) => void
	removeFromQueue: (index: number) => void
	clearQueue: () => void
	next: () => void
	prev: () => void
	onEnded: () => void
	togglePlay: () => void
	setVolume: (volume: number) => void
	toggleMute: () => void
	setPlaybackRate: (rate: PlaybackRate) => void
	cycleRepeatMode: () => void
	toggleQueue: () => void
	pushToast: (message: string, kind?: ToastKind) => void
	dismissToast: (id: number) => void
}

const NEXT_REPEAT_MODE: Record<RepeatMode, RepeatMode> = {
	list: 'one',
	one: 'shuffle',
	shuffle: 'list',
}

const SHUFFLE_HISTORY_LIMIT = 200

let toastId = 0

function selectTrack(
	state: PlayerState,
	queue: UnifiedTrack[],
	index: number,
	isPlaying = true,
	preserveTime = false,
) {
	const track = queue[index]
	const duration = track?.duration ?? 0
	const maxTime = duration > 0 ? duration : Infinity

	// Retrying the same track keeps its position so the stream resumes where it failed.
	const currentTime =
		preserveTime && track && Number.isFinite(state.currentTime)
			? Math.min(Math.max(0, state.currentTime), maxTime)
			: 0

	return {
		queue,
		currentIndex: index,
		playbackId: state.playbackId + 1,
		currentTime,
		duration,
		isPlaying: Boolean(track) && isPlaying,
		isLoadingStream: Boolean(track),
		streamError: null,
		accentRgb: DEFAULT_ACCENT,
	}
}

function resetShuffle(): Pick<
	PlayerState,
	'shuffleHistory' | 'shuffleRemaining'
> {
	return { shuffleHistory: [], shuffleRemaining: [] }
}

function pushShuffleHistory(history: string[], key: string | undefined) {
	return key === undefined
		? history
		: [...history, key].slice(-SHUFFLE_HISTORY_LIMIT)
}

function adjacentIndex({ currentIndex, queue }: PlayerState, step: number) {
	return (currentIndex + step + queue.length) % queue.length
}

export interface ShufflePickResult {
	index: number
	remaining: string[]
}

/**
 * Picks the next track of a non-repeating shuffle cycle. Stale keys are dropped,
 * and the cycle refills from the whole queue (minus the current track) once exhausted.
 */
export function pickNextShuffleIndex(
	queueKeys: readonly string[],
	currentKey: string | undefined,
	remainingKeys: readonly string[],
	randomValue = Math.random(),
): ShufflePickResult {
	const queued = new Set(queueKeys)

	const unplayed = remainingKeys.filter(
		(key) => key !== currentKey && queued.has(key),
	)

	const candidates = unplayed.length
		? unplayed
		: queueKeys.filter((key) => key !== currentKey)

	if (!candidates.length)
		return {
			index: currentKey === undefined ? -1 : queueKeys.indexOf(currentKey),
			remaining: [],
		}

	const ratio = Number.isFinite(randomValue) ? randomValue : 0

	const slot = Math.min(
		candidates.length - 1,
		Math.max(0, Math.floor(ratio * candidates.length)),
	)

	const picked = candidates[slot]

	return {
		index: picked === undefined ? -1 : queueKeys.indexOf(picked),
		remaining: candidates.filter((_, position) => position !== slot),
	}
}

function shuffleForward(state: PlayerState) {
	const { queue, currentIndex, shuffleHistory, shuffleRemaining } = state
	const currentKey = queue[currentIndex]?.uniqueKey

	const { index, remaining } = pickNextShuffleIndex(
		queue.map(({ uniqueKey }) => uniqueKey),
		currentKey,
		shuffleRemaining,
	)

	return {
		...selectTrack(state, queue, index),
		shuffleHistory: pushShuffleHistory(shuffleHistory, currentKey),
		shuffleRemaining: remaining,
	}
}

function shuffleBackward(state: PlayerState) {
	const { queue, currentIndex, shuffleHistory, shuffleRemaining } = state
	const currentKey = queue[currentIndex]?.uniqueKey
	const history = [...shuffleHistory]
	let target = -1

	// Skip entries that were removed from the queue or point at the current track.
	while (target < 0 && history.length > 0) {
		const key = history.pop()

		if (key !== currentKey)
			target = queue.findIndex(({ uniqueKey }) => uniqueKey === key)
	}

	if (target < 0)
		target =
			currentIndex < 0
				? queue.length - 1
				: (currentIndex - 1 + queue.length) % queue.length

	const targetKey = queue[target]?.uniqueKey

	const remaining = shuffleRemaining.filter(
		(remainingKey) => remainingKey !== targetKey,
	)

	// The track we step back from was not finished, so it stays in the cycle.
	const keepCurrent =
		currentKey !== undefined &&
		currentKey !== targetKey &&
		!remaining.includes(currentKey)

	return {
		...selectTrack(state, queue, target),
		shuffleHistory: history,
		shuffleRemaining:
			keepCurrent && currentKey !== undefined
				? [currentKey, ...remaining]
				: remaining,
	}
}

type QueueBookkeeping = Pick<
	PlayerState,
	'shuffleHistory' | 'shuffleRemaining' | 'upNextKeys'
>

/** Selects the highest-priority "Play Next" track that is still queued. */
function takeUpNext(state: PlayerState) {
	const { queue, currentIndex, upNextKeys, shuffleRemaining } = state
	const currentKey = queue[currentIndex]?.uniqueKey

	const position = upNextKeys.findIndex(
		(key) =>
			key !== currentKey && queue.some(({ uniqueKey }) => uniqueKey === key),
	)

	if (position < 0) return null

	const targetKey = upNextKeys[position]
	const target = queue.findIndex(({ uniqueKey }) => uniqueKey === targetKey)

	return {
		...selectTrack(state, queue, target),
		// Stale keys ahead of the picked one are dropped together with it.
		upNextKeys: upNextKeys.slice(position + 1),
		shuffleRemaining: shuffleRemaining.filter((key) => key !== targetKey),
		shuffleHistory:
			state.repeatMode === 'shuffle'
				? pushShuffleHistory(state.shuffleHistory, currentKey)
				: state.shuffleHistory,
	}
}

function advance(state: PlayerState) {
	const upNext = takeUpNext(state)

	if (upNext) return upNext

	const forward =
		state.repeatMode === 'shuffle'
			? shuffleForward(state)
			: selectTrack(
					state,
					state.queue,
					state.currentIndex < 0 ? 0 : adjacentIndex(state, 1),
				)

	// Every pending key is stale or already playing, so none is left to honour.
	return { ...forward, upNextKeys: [] }
}

/** Keeps shuffle back-navigation and "Play Next" consistent after a manual pick. */
function manualSwitch(
	state: PlayerState,
	nextTrack: UnifiedTrack,
): Partial<QueueBookkeeping> {
	const prevTrack = state.queue[state.currentIndex]
	const nextKey = nextTrack.uniqueKey

	if (!prevTrack || prevTrack.uniqueKey === nextKey) return {}

	const upNextKeys = state.upNextKeys.filter((key) => key !== nextKey)

	if (state.repeatMode !== 'shuffle') return { upNextKeys }

	return {
		upNextKeys,
		shuffleHistory: pushShuffleHistory(
			state.shuffleHistory,
			prevTrack.uniqueKey,
		),
		shuffleRemaining: state.shuffleRemaining.filter((key) => key !== nextKey),
	}
}

function savePlaybackSettings(patch: Partial<DesktopSettings>) {
	void window.vvplayer.settings.update(patch).catch((error: Error) => {
		playerStore
			.getState()
			.pushToast('设置保存失败 · ' + errorMessage(error), 'error')
	})
}

export const playerStore = createStore<PlayerState>((set, get) => ({
	queue: [],
	queueKind: 'tracks',
	currentIndex: -1,
	playbackId: 0,
	isPlaying: false,
	currentTime: 0,
	duration: 0,
	volume: 1,
	isMuted: false,
	playbackRate: 1,
	repeatMode: 'list',
	isLoadingStream: false,
	streamError: null,
	accentRgb: DEFAULT_ACCENT,
	isQueueOpen: false,
	toasts: [],
	shuffleHistory: [],
	shuffleRemaining: [],
	upNextKeys: [],
	hydrateSettings: ({ volume, playbackRate, repeatMode }) =>
		set({
			volume,
			playbackRate: PLAYBACK_RATES.find((rate) => rate === playbackRate) ?? 1,
			repeatMode,
			...resetShuffle(),
		}),
	playTrack: (track) =>
		set((state) => {
			const index = state.queue.findIndex(
				({ uniqueKey }) => uniqueKey === track.uniqueKey,
			)

			const isCurrent = index === state.currentIndex && index >= 0

			if (isCurrent && !state.streamError) return { isPlaying: true }

			const queue = index < 0 ? [...state.queue, track] : state.queue

			return {
				...selectTrack(
					state,
					queue,
					index < 0 ? queue.length - 1 : index,
					true,
					isCurrent,
				),
				...manualSwitch(state, track),
			}
		}),
	playQueue: (tracks, kind = 'tracks') =>
		set((state) => {
			const queue = distinctTracks(tracks)

			return {
				...selectTrack(state, queue, queue.length ? 0 : -1),
				...resetShuffle(),
				upNextKeys: [],
				queueKind: kind,
			}
		}),
	restoreSession: ({ queue, currentIndex, currentTime, queueKind }) =>
		set((state) => {
			if (!queue.length) return state

			const kind = queueKind ?? 'tracks'

			// An unselected queue is restored as-is without resolving any stream.
			if (currentIndex === -1)
				return {
					...selectTrack(state, queue, -1, false),
					...resetShuffle(),
					upNextKeys: [],
					queueKind: kind,
				}

			const track = queue[currentIndex]

			if (
				!Number.isInteger(currentIndex) ||
				currentIndex < 0 ||
				!track ||
				!Number.isFinite(currentTime) ||
				currentTime < 0
			)
				return state

			const duration = track.duration ?? 0

			const maxTime =
				Number.isFinite(duration) && duration > 0 ? duration : Infinity

			return {
				...selectTrack(state, queue, currentIndex, false),
				...resetShuffle(),
				upNextKeys: [],
				currentTime: Math.min(currentTime, maxTime),
				queueKind: kind,
			}
		}),
	playIndex: (index) =>
		set((state) => {
			const track = state.queue[index]

			if (!track) return state

			const isCurrent = index === state.currentIndex

			if (isCurrent && !state.streamError) return { isPlaying: true }

			return {
				...selectTrack(state, state.queue, index, true, isCurrent),
				...manualSwitch(state, track),
			}
		}),
	appendToQueue: (track) => {
		const { queue, pushToast } = get()

		if (queue.some(({ uniqueKey }) => uniqueKey === track.uniqueKey)) {
			pushToast('歌曲已在队列中')

			return
		}

		set({ queue: [...queue, track] })
		pushToast('已加入队列')
	},
	playNext: (track) => {
		const { queue, currentIndex, upNextKeys, pushToast } = get()
		const current = queue[currentIndex]

		if (current?.uniqueKey === track.uniqueKey) {
			pushToast('当前正在播放该歌曲')

			return
		}

		const rest = queue.filter(({ uniqueKey }) => uniqueKey !== track.uniqueKey)

		// The newest "Play Next" pick plays first, even in shuffle mode.
		const nextKeys = [
			track.uniqueKey,
			...upNextKeys.filter((key) => key !== track.uniqueKey),
		]

		if (current) {
			const currentKey = current.uniqueKey
			const anchor = rest.findIndex(({ uniqueKey }) => uniqueKey === currentKey)

			// Only the queue order changes; playbackId stays so playback continues.
			set({
				queue: [...rest.slice(0, anchor + 1), track, ...rest.slice(anchor + 1)],
				currentIndex: anchor,
				upNextKeys: nextKeys,
			})
		} else {
			// With nothing selected, next() starts from this track.
			set({ queue: [track, ...rest], upNextKeys: nextKeys })
		}

		pushToast('已设为下一首播放')
	},
	moveInQueue: (fromIndex, toIndex) =>
		set((state) => {
			const { queue, currentIndex } = state
			const moved = queue[fromIndex]

			if (!moved || !queue[toIndex] || fromIndex === toIndex) return state

			const rest = queue.filter((_, position) => position !== fromIndex)

			const nextQueue = [
				...rest.slice(0, toIndex),
				moved,
				...rest.slice(toIndex),
			]

			const currentKey = queue[currentIndex]?.uniqueKey

			if (currentKey === undefined) return { queue: nextQueue }

			return {
				queue: nextQueue,
				currentIndex: nextQueue.findIndex(
					({ uniqueKey }) => uniqueKey === currentKey,
				),
			}
		}),
	removeFromQueue: (index) =>
		set((state) => {
			const removed = state.queue[index]

			if (!removed) return state

			const removedKey = removed.uniqueKey
			const queue = state.queue.filter((_, position) => position !== index)

			const pruned = {
				upNextKeys: state.upNextKeys.filter((key) => key !== removedKey),
				shuffleRemaining: state.shuffleRemaining.filter(
					(key) => key !== removedKey,
				),
			}

			if (index === state.currentIndex) {
				const nextIndex = Math.min(index, queue.length - 1)

				return {
					...selectTrack(state, queue, nextIndex, state.isPlaying),
					...pruned,
				}
			}

			const currentIndex =
				state.currentIndex - Number(index < state.currentIndex)

			return { queue, currentIndex, ...pruned }
		}),
	clearQueue: () =>
		set((state) => ({
			...selectTrack(state, [], -1),
			...resetShuffle(),
			upNextKeys: [],
			queueKind: 'tracks',
		})),
	next: () =>
		set((state) => {
			if (!state.queue.length) return state

			return advance(state)
		}),
	prev: () =>
		set((state) => {
			if (!state.queue.length) return state

			if (state.repeatMode === 'shuffle') return shuffleBackward(state)

			const index =
				state.currentIndex < 0
					? state.queue.length - 1
					: adjacentIndex(state, -1)

			return selectTrack(state, state.queue, index)
		}),
	onEnded: () =>
		set((state) => {
			if (!state.queue.length) return state

			if (state.repeatMode === 'one')
				return selectTrack(state, state.queue, state.currentIndex)

			return advance(state)
		}),
	togglePlay: () =>
		set((state) => {
			const { currentIndex, queue, streamError } = state

			if (!queue.length) return state

			if (currentIndex < 0 || streamError)
				return selectTrack(
					state,
					queue,
					Math.max(0, currentIndex),
					true,
					streamError !== null && currentIndex >= 0,
				)

			return { isPlaying: !state.isPlaying }
		}),
	setVolume: (volume) => {
		const value = Math.min(1, Math.max(0, volume))
		set({ volume: value, isMuted: false })
		savePlaybackSettings({ volume: value })
	},
	toggleMute: () => set((state) => ({ isMuted: !state.isMuted })),
	setPlaybackRate: (playbackRate) => {
		set({ playbackRate })
		savePlaybackSettings({ playbackRate })
	},
	cycleRepeatMode: () => {
		const repeatMode = NEXT_REPEAT_MODE[get().repeatMode]

		// Every mode change starts a fresh shuffle cycle and drops stale history.
		set({ repeatMode, ...resetShuffle() })
		savePlaybackSettings({ repeatMode })
	},
	toggleQueue: () => set((state) => ({ isQueueOpen: !state.isQueueOpen })),
	pushToast: (message, kind = 'info') => {
		const id = ++toastId
		set((state) => ({
			toasts: [...state.toasts.slice(-3), { id, message, kind }],
		}))
		window.setTimeout(
			() => get().dismissToast(id),
			kind === 'error' ? 8500 : 5500,
		)
	},
	dismissToast: (id) =>
		set((state) => ({
			toasts: state.toasts.filter((toast) => toast.id !== id),
		})),
}))

export const selectCurrentTrack = (state: PlayerState) =>
	state.queue[state.currentIndex]

export function usePlayerStore<T>(selector: (state: PlayerState) => T) {
	return useStore(playerStore, selector)
}
