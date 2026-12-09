import { ArkErrors, type as arkType } from 'arktype'

import type { UnifiedMusicTrack, VVScene } from '@/features/vv/types'
import log from '@/utils/log'
import { storage } from '@/utils/mmkv'

const STORAGE_KEY = 'vv.radio.recentSeeds.v1'
const DAY = 24 * 60 * 60 * 1000
const MAX_AGE = 30 * DAY
const MAX_ENTRIES = 200

const recentSeedList = arkType({
	key: 'string',
	source: "'bilibili' | 'youtube'",
	usedAt: 'number',
}).array()

type RecentSeed = (typeof recentSeedList.infer)[number]

function seedId(seed: Pick<RecentSeed, 'key' | 'source'>) {
	return `${seed.source}:${seed.key}`
}

function seedKey(track: UnifiedMusicTrack) {
	if (track.youtubeSong) return `youtube::${track.youtubeSong.videoId}`

	const bvid = track.bilibiliTrack?.bilibiliMetadata.bvid

	return bvid ? `bilibili::${bvid}` : track.uniqueKey
}

function recencyWeight(age: number) {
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
	candidates: readonly UnifiedMusicTrack[],
	{
		scene,
		recentSeeds,
		count,
		now = Date.now(),
		random = Math.random,
	}: {
		scene: VVScene
		recentSeeds: readonly RecentSeed[]
		count: number
		now?: number
		random?: () => number
	},
): UnifiedMusicTrack[] {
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

		return [{ value: track, weight: base * recencyWeight(age) }]
	})

	return sampleWeighted(entries, count, random)
}

export function getRecentRadioSeeds(now = Date.now()): RecentSeed[] {
	try {
		const entries = recentSeedList(
			JSON.parse(storage.getString(STORAGE_KEY) ?? '[]'),
		)

		if (entries instanceof ArkErrors) throw new Error(entries.summary)

		return entries
			.filter(({ usedAt }) => now - usedAt <= MAX_AGE)
			.slice(0, MAX_ENTRIES)
	} catch (error) {
		log.warning('vv.radio.seed_history_read_failed', {}, error)

		return []
	}
}

export function recordRecentRadioSeeds(
	seeds: readonly UnifiedMusicTrack[],
	now = Date.now(),
) {
	const entries = new Map<string, RecentSeed>()

	for (const seed of seeds) {
		const entry = { key: seedKey(seed), source: seed.source, usedAt: now }
		entries.set(seedId(entry), entry)
	}

	for (const entry of getRecentRadioSeeds(now)) {
		const id = seedId(entry)

		if (!entries.has(id)) entries.set(id, entry)
	}

	storage.set(
		STORAGE_KEY,
		JSON.stringify(
			[...entries.values()]
				.sort((a, b) => b.usedAt - a.usedAt)
				.slice(0, MAX_ENTRIES),
		),
	)
}
