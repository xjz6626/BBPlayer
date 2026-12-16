import type { PlayStatsSummary, PlayTotals } from '../shared/ipc'

import type { DesktopStorage } from './storage'

function localDate(date: Date) {
	const month = String(date.getMonth() + 1).padStart(2, '0')
	const day = String(date.getDate()).padStart(2, '0')

	return `${date.getFullYear()}-${month}-${day}`
}

function addPlay(totals: PlayTotals, durationSec: number) {
	totals.count++
	totals.durationSec += durationSec
}

function topTen<T extends PlayTotals>(items: Iterable<T>) {
	return [...items]
		.sort((a, b) => b.count - a.count || b.durationSec - a.durationSec)
		.slice(0, 10)
}

export class PlayStats {
	constructor(private readonly storage: DesktopStorage) {}

	getSummary(days = 365): PlayStatsSummary {
		if (!Number.isSafeInteger(days) || days < 1 || days > 36_600)
			throw new RangeError('Days must be an integer from 1 to 36600')

		const now = new Date()

		const heatmap = Array.from({ length: days }, (_entry, index) => ({
			date: localDate(
				new Date(
					now.getFullYear(),
					now.getMonth(),
					now.getDate() - days + index + 1,
				),
			),
			count: 0,
			durationSec: 0,
		}))

		const dates = new Map(heatmap.map((bucket) => [bucket.date, bucket]))

		const sourceBreakdown: PlayStatsSummary['sourceBreakdown'] = {
			bilibili: { count: 0, durationSec: 0 },
			youtube: { count: 0, durationSec: 0 },
		}

		const sceneBreakdown: PlayStatsSummary['sceneBreakdown'] = {
			vocaloid_cn: { count: 0, durationSec: 0 },
			vocaloid_jp: { count: 0, durationSec: 0 },
			anime: { count: 0, durationSec: 0 },
			other: { count: 0, durationSec: 0 },
		}

		const tracks = new Map<string, PlayStatsSummary['topTracks'][number]>()
		const artists = new Map<string, PlayStatsSummary['topArtists'][number]>()
		const totals = { count: 0, durationSec: 0 }

		for (const {
			track,
			playedAt,
			listenedSec,
		} of this.storage.getPlayEvents()) {
			const bucket = dates.get(localDate(new Date(playedAt)))

			if (!bucket) continue
			addPlay(bucket, listenedSec)
			addPlay(totals, listenedSec)
			addPlay(sourceBreakdown[track.source], listenedSec)
			addPlay(sceneBreakdown[track.scene], listenedSec)

			const trackTotals = tracks.get(track.uniqueKey) ?? {
				track,
				count: 0,
				durationSec: 0,
			}

			addPlay(trackTotals, listenedSec)
			tracks.set(track.uniqueKey, trackTotals)

			const artistName = track.artistName.trim()
			const artistKey = artistName.toLowerCase()

			if (artistKey) {
				const artistTotals = artists.get(artistKey) ?? {
					artistName,
					count: 0,
					durationSec: 0,
				}

				addPlay(artistTotals, listenedSec)
				artists.set(artistKey, artistTotals)
			}
		}

		return {
			totalPlays: totals.count,
			totalDurationSec: totals.durationSec,
			sourceBreakdown,
			sceneBreakdown,
			topTracks: topTen(tracks.values()),
			topArtists: topTen(artists.values()),
			heatmap,
		}
	}

	getHistory(keyword = '', limit?: number) {
		if (limit !== undefined && (!Number.isSafeInteger(limit) || limit < 0))
			throw new RangeError('History limit must be a non-negative integer')

		const query = keyword.trim().toLowerCase()
		const entries = this.storage.getPlayEvents()

		const matches = query
			? entries.filter(
					({ track }) =>
						track.title.toLowerCase().includes(query) ||
						track.artistName.toLowerCase().includes(query),
				)
			: entries

		return matches.slice(0, limit)
	}
}
