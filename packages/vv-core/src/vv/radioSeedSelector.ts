import type { UnifiedTrack, VVScene, VVSource } from '../types/media.ts'

const DAY = 24 * 60 * 60 * 1000
const MAX_AGE = 30 * DAY
const MAX_ENTRIES = 200

export interface RecentSeed {
	key: string
	source: VVSource
	usedAt: number
}

export interface RadioSeedSelection {
	scene: VVScene
	recentSeeds: readonly RecentSeed[]
	count: number
	now?: number
	random?: () => number
}

function seedId(seed: Pick<RecentSeed, 'key' | 'source'>) {
	return `${seed.source}:${seed.key}`
}

function seedKey(track: UnifiedTrack) {
	if (track.youtubeSong) return `youtube::${track.youtubeSong.videoId}`

	const bvid = track.bilibiliTrack?.bilibiliMetadata.bvid

	return bvid ? `bilibili::${bvid}` : track.uniqueKey
}

export function radioSeedRecencyWeight(age: number) {
	if (age < DAY) return 0.05

	if (age < 2 * DAY) return 0.15

	if (age < 4 * DAY) return 0.4

	if (age < 7 * DAY) return 0.7

	return 1
}

export function sampleWeighted<T>(
	entries: readonly { value: T; weight: number }[],
	count: number,
	random = Math.random,
): T[] {
	const pool = [...entries]
	const picked: T[] = []
	let total = pool.reduce((sum, entry) => sum + entry.weight, 0)

	while (picked.length < count && pool.length) {
		let remaining = random() * total
		let index = 0

		while (index < pool.length - 1 && remaining >= pool[index].weight) {
			remaining -= pool[index].weight
			index++
		}

		const [entry] = pool.splice(index, 1)
		total -= entry.weight
		picked.push(entry.value)
	}

	return picked
}

export function pickWeightedSeeds(
	candidates: readonly UnifiedTrack[],
	{
		scene,
		recentSeeds,
		count,
		now = Date.now(),
		random = Math.random,
	}: RadioSeedSelection,
): UnifiedTrack[] {
	const lastUsed = new Map<string, number>()

	for (const seed of recentSeeds) {
		const id = seedId(seed)
		lastUsed.set(id, Math.max(lastUsed.get(id) ?? -Infinity, seed.usedAt))
	}

	const seen = new Set<string>()

	const entries = candidates.flatMap((track) => {
		const id = seedId({ source: track.source, key: seedKey(track) })

		if (seen.has(id)) return []
		seen.add(id)
		const base = track.scene === scene ? 2.2 : track.scene === 'other' ? 1 : 1.3
		const age = now - (lastUsed.get(id) ?? -Infinity)

		return [{ value: track, weight: base * radioSeedRecencyWeight(age) }]
	})

	return sampleWeighted(entries, count, random)
}

export function pickRadioSeeds(
	candidates: readonly UnifiedTrack[],
	selection: RadioSeedSelection,
): Record<VVSource, UnifiedTrack[]> {
	const pools: Record<VVSource, UnifiedTrack[]> = { bilibili: [], youtube: [] }

	for (const track of candidates) {
		if (
			track.score > 0 &&
			track.bilibiliTrack?.bilibiliMetadata.videoIsValid !== false
		)
			pools[track.source].push(track)
	}

	const now = selection.now ?? Date.now()
	const options = { ...selection, now }

	return {
		bilibili: pickWeightedSeeds(pools.bilibili, options),
		youtube: pickWeightedSeeds(pools.youtube, options),
	}
}

export function recordRecentRadioSeeds(
	seeds: readonly UnifiedTrack[],
	history: readonly RecentSeed[],
	now = Date.now(),
): RecentSeed[] {
	const entries = new Map<string, RecentSeed>()

	for (const seed of seeds) {
		const entry = { key: seedKey(seed), source: seed.source, usedAt: now }
		entries.set(seedId(entry), entry)
	}

	for (const entry of history) {
		const id = seedId(entry)
		const previous = entries.get(id)

		if (
			now - entry.usedAt <= MAX_AGE &&
			(!previous || entry.usedAt > previous.usedAt)
		)
			entries.set(id, entry)
	}

	return [...entries.values()]
		.sort((a, b) => b.usedAt - a.usedAt)
		.slice(0, MAX_ENTRIES)
}
