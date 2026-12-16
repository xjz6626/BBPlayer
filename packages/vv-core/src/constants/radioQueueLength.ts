export const DEFAULT_RADIO_QUEUE_LENGTH = 20
export const RADIO_QUEUE_LENGTH_OPTIONS = [10, 20, 30, 40, 50] as const

// Imported queues can use presets outside the current picker.
const STORED_QUEUE_LENGTHS = [
	...RADIO_QUEUE_LENGTH_OPTIONS,
	15,
	25,
	60,
] as const

export type RadioQueueLength = (typeof STORED_QUEUE_LENGTHS)[number]

export function normalizeRadioQueueLength(
	value: number | string | boolean | null | undefined,
): RadioQueueLength {
	return (
		STORED_QUEUE_LENGTHS.find((option) => option === value) ??
		DEFAULT_RADIO_QUEUE_LENGTH
	)
}
