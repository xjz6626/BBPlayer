import type { UnifiedTrack } from '@bbplayer/vv-core'

import type { PlaybackSession, QueueKind } from '@/stores/usePlayerStore'

export const PLAYBACK_SESSION_KEY = 'vvplayer:playback-session:v1'
export const MAX_SESSION_QUEUE_LENGTH = 500

function isPlainObject(
	value: Partial<PlaybackSession> | Partial<UnifiedTrack>,
) {
	return (
		!Array.isArray(value) &&
		Object.prototype.toString.call(value) === '[object Object]'
	)
}

function isString(value: string | null | undefined): value is string {
	return Object.prototype.toString.call(value) === '[object String]'
}

function isNonNegativeFinite(
	value: number | null | undefined,
): value is number {
	return (
		value !== null &&
		value !== undefined &&
		Number.isFinite(value) &&
		value >= 0
	)
}

function isQueueKind(value: QueueKind | undefined): value is QueueKind {
	return value === 'tracks' || value === 'roaming' || value === 'similar'
}

function isSessionTrack(
	value: Partial<UnifiedTrack> | null | undefined,
): value is UnifiedTrack {
	if (value === null || value === undefined || !isPlainObject(value))
		return false

	const {
		uniqueKey,
		source,
		title,
		artistName,
		coverUrl,
		duration,
		scene,
		badges,
	} = value

	return (
		isString(uniqueKey) &&
		uniqueKey.length > 0 &&
		(source === 'bilibili' || source === 'youtube') &&
		isString(title) &&
		isString(artistName) &&
		(coverUrl === null || isString(coverUrl)) &&
		isNonNegativeFinite(duration) &&
		isString(scene) &&
		Array.isArray(badges) &&
		badges.every((badge) => isString(badge))
	)
}

function isSessionPosition(
	queueLength: number,
	currentIndex: number | undefined,
	currentTime: number | undefined,
) {
	// An unselected queue is stored with index -1 and no playback position.
	if (currentIndex === -1) return currentTime === 0

	return (
		currentIndex !== undefined &&
		Number.isInteger(currentIndex) &&
		currentIndex >= 0 &&
		currentIndex < queueLength &&
		isNonNegativeFinite(currentTime)
	)
}

function isPlaybackSession(
	value: Partial<PlaybackSession> | null | undefined,
): value is PlaybackSession {
	if (value === null || value === undefined || !isPlainObject(value))
		return false

	const { queue, currentIndex, currentTime, queueKind } = value

	return (
		Array.isArray(queue) &&
		queue.length >= 1 &&
		queue.length <= MAX_SESSION_QUEUE_LENGTH &&
		queue.every((track) => isSessionTrack(track)) &&
		isSessionPosition(queue.length, currentIndex, currentTime) &&
		(queueKind === undefined || isQueueKind(queueKind))
	)
}

export function parsePlaybackSession(raw: string): PlaybackSession | null {
	try {
		// SAFETY: Stored data is untrusted; isPlaybackSession validates every field before use.
		const value = JSON.parse(raw) as Partial<PlaybackSession> | null

		if (!isPlaybackSession(value)) return null

		const { queue, currentIndex, currentTime, queueKind } = value

		// Sessions saved before queueKind existed restore as a plain track queue.
		return {
			queue,
			currentIndex,
			currentTime,
			queueKind: queueKind ?? 'tracks',
		}
	} catch {
		return null
	}
}

export function trimPlaybackSession({
	queue,
	currentIndex,
	currentTime,
	queueKind,
}: PlaybackSession): PlaybackSession | null {
	if (!queue.length) return null

	const kind = queueKind ?? 'tracks'

	if (currentIndex === -1)
		return {
			queue: queue.slice(0, MAX_SESSION_QUEUE_LENGTH),
			currentIndex: -1,
			currentTime: 0,
			queueKind: kind,
		}

	if (
		!Number.isInteger(currentIndex) ||
		currentIndex < 0 ||
		currentIndex >= queue.length
	)
		return null

	// Keep a window around the current track so oversized queues stay valid.
	const start = Math.min(
		Math.max(0, currentIndex - Math.floor(MAX_SESSION_QUEUE_LENGTH / 2)),
		Math.max(0, queue.length - MAX_SESSION_QUEUE_LENGTH),
	)

	return {
		queue: queue.slice(start, start + MAX_SESSION_QUEUE_LENGTH),
		currentIndex: currentIndex - start,
		currentTime: Number.isFinite(currentTime) ? Math.max(0, currentTime) : 0,
		queueKind: kind,
	}
}
