import { and, count, desc, eq, gt, gte, inArray, max } from 'drizzle-orm'

import { matchTasteTags } from '@/features/vv/recommendationLogic'
import { useTracedQuery } from '@/hooks/utils/useTracedQuery'
import db from '@/lib/db/db'
import { artists, playHistory, tracks } from '@/lib/db/schema'
import { trackService } from '@/lib/services/trackService'
import type { BilibiliTrack, YouTubeTrack } from '@/types/core/media'

export interface LocalTasteProfile {
	topArtistNames: Set<string>
	topTagIds: string[]
	recentBilibiliSeeds: BilibiliTrack[]
	recentYouTubeSeeds: YouTubeTrack[]
}

export const EMPTY_TASTE_PROFILE: LocalTasteProfile = {
	topArtistNames: new Set<string>(),
	topTagIds: [],
	recentBilibiliSeeds: [],
	recentYouTubeSeeds: [],
}

async function loadStoredSeeds(seedIds: number[]) {
	if (!seedIds.length) return []

	const stored = await db.query.tracks.findMany({
		where: inArray(tracks.id, seedIds),
		with: { artist: true, bilibiliMetadata: true, localMetadata: true },
	})

	const byId = new Map(stored.map((item) => [item.id, item]))

	return seedIds.flatMap((id) => {
		const track = trackService.formatTrack(byId.get(id))

		return track ? [track] : []
	})
}

export async function getAllTimeRadioHistorySeeds(
	source: 'bilibili' | 'youtube',
	maxTracks = 80,
) {
	const history = await db
		.select({ trackId: tracks.id })
		.from(playHistory)
		.innerJoin(tracks, eq(playHistory.trackId, tracks.id))
		.where(and(eq(tracks.source, source), gt(playHistory.durationPlayed, 0)))
		.groupBy(tracks.id)
		.orderBy(desc(max(playHistory.startTime)), desc(tracks.id))
		.limit(maxTracks)

	return loadStoredSeeds(history.map(({ trackId }) => trackId))
}

export async function getLocalTasteProfile(): Promise<LocalTasteProfile> {
	const since = Date.now() - 30 * 24 * 60 * 60 * 1000

	const history = await db
		.select({
			trackId: tracks.id,
			source: tracks.source,
			title: tracks.title,
			artistName: artists.name,
			plays: count(),
			latest: max(playHistory.startTime),
		})
		.from(playHistory)
		.innerJoin(tracks, eq(playHistory.trackId, tracks.id))
		.leftJoin(artists, eq(tracks.artistId, artists.id))
		.where(
			and(gte(playHistory.startTime, since), gt(playHistory.durationPlayed, 0)),
		)
		.groupBy(tracks.id)
		.orderBy(desc(count()), desc(max(playHistory.startTime)))

	const artistPlays = new Map<string, number>()
	const tagPlays = new Map<string, number>()

	for (const item of history) {
		if (item.artistName)
			artistPlays.set(
				item.artistName,
				(artistPlays.get(item.artistName) ?? 0) + item.plays,
			)

		for (const tag of matchTasteTags(`${item.title} ${item.artistName ?? ''}`))
			tagPlays.set(tag, (tagPlays.get(tag) ?? 0) + item.plays)
	}

	const profile: LocalTasteProfile = {
		topArtistNames: new Set(
			Array.from(artistPlays)
				.sort((a, b) => b[1] - a[1])
				.slice(0, 20)
				.map(([name]) => name),
		),
		topTagIds: Array.from(tagPlays)
			.sort((a, b) => b[1] - a[1])
			.map(([tag]) => tag),
		recentBilibiliSeeds: [],
		recentYouTubeSeeds: [],
	}

	const seedRows = history.flatMap((item) =>
		item.source === 'bilibili' || item.source === 'youtube' ? [item] : [],
	)

	const seedCounts = new Map<string, number>()

	const seeds = seedRows.filter((item) => {
		const seedCount = seedCounts.get(item.source) ?? 0
		seedCounts.set(item.source, seedCount + 1)

		return seedCount < 10
	})

	for (const track of await loadStoredSeeds(
		seeds.map(({ trackId }) => trackId),
	)) {
		if (track?.source === 'bilibili' && profile.recentBilibiliSeeds.length < 5)
			profile.recentBilibiliSeeds.push(track)

		if (track?.source === 'youtube' && profile.recentYouTubeSeeds.length < 5)
			profile.recentYouTubeSeeds.push(track)
	}

	return profile
}

export function useLocalTasteProfile() {
	return useTracedQuery({
		span: { name: 'vv.taste.local' },
		queryKey: ['vv', 'taste'],
		queryFn: getLocalTasteProfile,
		staleTime: 60_000,
		networkMode: 'always',
	})
}
