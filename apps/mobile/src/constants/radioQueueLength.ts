export const DEFAULT_RADIO_QUEUE_LENGTH = 20
export const RADIO_QUEUE_LENGTH_OPTIONS = [10, 20, 30, 40, 50] as const

// oxlint-disable-next-line anti-slop/no-unknown-parameters -- Decode the preset from persisted JSON.
export function normalizeRadioQueueLength(value: unknown): number {
	return (
		RADIO_QUEUE_LENGTH_OPTIONS.find((option) => option === value) ??
		DEFAULT_RADIO_QUEUE_LENGTH
	)
}
