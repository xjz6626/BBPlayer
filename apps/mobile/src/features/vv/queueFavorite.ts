import { classifyVocalContent } from '@/features/vv/classifier'
import type { VocalContentClassification } from '@/features/vv/classifier'
import type { YouTubePlayerTags } from '@/features/vv/singerTags'
import { isEditableYouTubePlaylist } from '@/features/youtube/playlistLogic'
import type {
	YouTubeCollectionItem,
	YouTubeSongItem,
} from '@/features/youtube/types'

export type YouTubeFavoriteBucket = 'vocaloid' | 'anime' | 'liked'

export function resolveYouTubeFavoriteBucket(
	scene: VocalContentClassification['scene'],
): YouTubeFavoriteBucket {
	return scene === 'cn_vocaloid' || scene === 'jp_vocaloid'
		? 'vocaloid'
		: scene === 'anime'
			? 'anime'
			: 'liked'
}

export function findTargetYouTubePlaylist(
	playlists: readonly YouTubeCollectionItem[],
	bucket: YouTubeFavoriteBucket,
): YouTubeCollectionItem | undefined {
	return playlists.find(
		(playlist) =>
			isEditableYouTubePlaylist(playlist) &&
			(bucket === 'vocaloid'
				? playlist.title.trim().toLowerCase() === 'vocaloid'
				: bucket === 'anime' &&
					['anime', 'anmie'].includes(playlist.title.trim().toLowerCase())),
	)
}

interface FavoriteDependencies {
	youtubeTagCache: {
		load: (videoId: string) => Promise<YouTubePlayerTags | undefined>
	}
	getEditableYouTubePlaylists: () => Promise<YouTubeCollectionItem[]>
	createYouTubePlaylist: (options: {
		title: string
		privacyStatus: 'PRIVATE'
	}) => Promise<YouTubeCollectionItem>
	addSongToYouTubePlaylist: (
		song: YouTubeSongItem,
		playlist: YouTubeCollectionItem,
	) => Promise<{ status: 'added' | 'duplicate' }>
	likeYouTubeSong: (videoId: string, liked: boolean) => Promise<void>
}

export interface YouTubeQueueFavoriteResult {
	vocaloidAdded: number
	animeAdded: number
	likedAdded: number
	duplicateCount: number
	failedCount: number
	createdPlaylists: string[]
}

/** Dependencies keep routing testable; one failure never prevents later songs from being saved. */
export async function favoriteYouTubeQueueTracks(
	tracks: readonly YouTubeSongItem[],
	deps: FavoriteDependencies,
): Promise<YouTubeQueueFavoriteResult> {
	const result: YouTubeQueueFavoriteResult = {
		vocaloidAdded: 0,
		animeAdded: 0,
		likedAdded: 0,
		duplicateCount: 0,
		failedCount: 0,
		createdPlaylists: [],
	}

	let playlists: Promise<YouTubeCollectionItem[]> | undefined
	const targets = new Map<string, Promise<YouTubeCollectionItem>>()

	for (const track of new Map(
		tracks.map((song) => [song.videoId, song]),
	).values()) {
		try {
			if (!/^[A-Za-z0-9_-]{11}$/.test(track.videoId))
				throw new Error('无效的 YouTube 歌曲 ID')

			// oxlint-disable-next-line no-await-in-loop -- Keep batches bounded and reuse each created playlist before continuing.
			const tags = await deps.youtubeTagCache
				.load(track.videoId)
				.catch(() => undefined)

			const bucket = resolveYouTubeFavoriteBucket(
				classifyVocalContent({
					title: track.title,
					artistName: track.artistName || tags?.author,
					keywords: [
						...(track.keywords ?? []),
						...(tags?.keywords ?? []),
						tags?.title ?? '',
					],
					description: tags?.shortDescription ?? track.description,
					duration: track.duration,
				}).scene,
			)

			if (bucket === 'liked') {
				// oxlint-disable-next-line no-await-in-loop
				await deps.likeYouTubeSong(track.videoId, true)
				result.likedAdded++
				continue
			}

			let target = targets.get(bucket)

			if (!target) {
				playlists ??= deps.getEditableYouTubePlaylists()
				target = playlists.then(async (available) => {
					const found = findTargetYouTubePlaylist(available, bucket)

					if (found) return found

					const created = await deps.createYouTubePlaylist({
						title: bucket,
						privacyStatus: 'PRIVATE',
					})

					result.createdPlaylists.push(bucket)

					return created
				})
				targets.set(bucket, target)
			}

			// oxlint-disable-next-line no-await-in-loop
			const playlist = await target

			// Inclusion from the picker is video-specific and must not be reused across a batch.
			// oxlint-disable-next-line no-await-in-loop
			const added = await deps.addSongToYouTubePlaylist(track, {
				...playlist,
				containsSelectedVideos: undefined,
			})

			if (added.status === 'duplicate') result.duplicateCount++
			else if (bucket === 'vocaloid') result.vocaloidAdded++
			else result.animeAdded++
		} catch {
			result.failedCount++
		}
	}

	return result
}
