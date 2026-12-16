import type { QueryClient } from '@tanstack/react-query'

import { youtubeCloudKey } from './keys'
import type { YouTubeSongItem } from './types'

/* oxlint-disable anti-slop/no-runtime-typeof, anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns, anti-slop/no-unsafe-dictionary-type -- Query cache entries have heterogeneous shapes; inspect them recursively without assuming one response type. */
function patchSongLikeStatus(
	data: unknown,
	videoId: string,
	likeStatus: 'LIKE' | 'INDIFFERENT',
): unknown {
	if (!data || typeof data !== 'object') return data

	if (Array.isArray(data)) {
		let changed = false

		const items = data.map((item) => {
			const updated = patchSongLikeStatus(item, videoId, likeStatus)

			if (updated !== item) changed = true

			return updated
		})

		return changed ? items : data
	}

	// SAFETY: The guards above narrow data to a non-null, non-array object; fields remain unknown.
	const record = data as Record<string, unknown>
	let updated = record

	if (record.videoId === videoId && record.likeStatus !== likeStatus)
		updated = { ...record, likeStatus }

	for (const [key, value] of Object.entries(record)) {
		const next = patchSongLikeStatus(value, videoId, likeStatus)

		if (next === value) continue

		if (updated === record) updated = { ...record }
		updated[key] = next
	}

	return updated
}
/* oxlint-enable anti-slop/no-runtime-typeof, anti-slop/no-unknown-parameters, anti-slop/no-unknown-returns, anti-slop/no-unsafe-dictionary-type */

/** Publish the confirmed state across cached songs; only refetch the affected song/library. */
export function updateYouTubeFavoriteCache(
	client: QueryClient,
	revision: string,
	song: YouTubeSongItem,
	liked: boolean,
) {
	const likeStatus = liked ? 'LIKE' : 'INDIFFERENT'
	const songKey = [...youtubeCloudKey, 'player-song', revision, song.videoId]
	client.setQueryData<YouTubeSongItem>(songKey, (previous) => ({
		...(previous ?? song),
		likeStatus,
	}))

	for (const [queryKey, data] of client.getQueriesData({
		queryKey: [...youtubeCloudKey, revision],
	})) {
		const updated = patchSongLikeStatus(data, song.videoId, likeStatus)

		if (updated !== data) client.setQueryData(queryKey, updated)
	}

	void client.invalidateQueries({ queryKey: songKey, exact: true })
	void client.invalidateQueries({
		queryKey: [...youtubeCloudKey, revision, 'VLLM'],
		exact: true,
	})
	void client.invalidateQueries({
		queryKey: [...youtubeCloudKey, revision, 'collection', 'VLLM'],
	})
}
