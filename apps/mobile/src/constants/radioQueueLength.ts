export const DEFAULT_RADIO_QUEUE_LENGTH = 20

export const RADIO_QUEUE_LENGTH_OPTIONS = [10, 20, 30, 40, 50] as const

export const DESKTOP_BACKUP_QUEUE_LENGTHS = [15, 25, 40, 60] as const

export const DEFAULT_TRACK_RADIO_QUEUE_LENGTH = 5

export const TRACK_RADIO_QUEUE_LENGTH_OPTIONS = [
	1, 2, 3, 4, 5, 6, 7, 8, 9, 10,
] as const

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Decode the preset from persisted JSON.
export function normalizeRadioQueueLength(value: unknown): number {
	return (
		RADIO_QUEUE_LENGTH_OPTIONS.find((option) => option === value) ??
		DESKTOP_BACKUP_QUEUE_LENGTHS.find((option) => option === value) ??
		DEFAULT_RADIO_QUEUE_LENGTH
	)
}

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Decode the track radio length from persisted JSON.
export function normalizeTrackRadioQueueLength(value: unknown): number {
	return (
		TRACK_RADIO_QUEUE_LENGTH_OPTIONS.find((option) => option === value) ??
		DEFAULT_TRACK_RADIO_QUEUE_LENGTH
	)
}
