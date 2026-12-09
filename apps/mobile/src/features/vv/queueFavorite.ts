import { classifyVocalContent } from '@/features/vv/classifier'
import type { VocalContentClassification } from '@/features/vv/classifier'
import type { YouTubePlayerTags } from '@/features/vv/singerTags'
import { isEditableYouTubePlaylist } from '@/features/youtube/playlistLogic'
import type {
	YouTubeCollectionItem,
	YouTubeSongItem,
} from '@/features/youtube/types'
import log from '@/utils/log'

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
	delayMs?: number
}

export interface YouTubeQueueFavoriteResult {
	vocaloidAdded: number
	animeAdded: number
	likedAdded: number
	duplicateCount: number
	failedCount: number
	failureReasons: string[]
	createdPlaylists: string[]
}

function isTransientWriteError(error: Error) {
	const { message } = error

	if (
		/permission|forbidden|unauthorized|not allowed|sign.?in|log.?in|validation|invalid|权限|无权|登录|无效|只读/i.test(
			message,
		)
	)
		return false

	return /\b(?:429|5\d{2})\b|too many requests|network (?:error|request failed)|failed to fetch|unable to (?:resolve host|connect)|failed to connect|unknownhostexception|connectexception|sockettimeout(?:exception)?|socket closed|connection (?:reset|refused|closed|abort)|timed out|\btimeout\b|\b(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN)\b/i.test(
		message,
	)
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
		failureReasons: [],
		createdPlaylists: [],
	}

	let playlists: YouTubeCollectionItem[] | undefined
	const targets = new Map<YouTubeFavoriteBucket, YouTubeCollectionItem>()
	const delayMs = deps.delayMs ?? 120
	let hasWritten = false

	async function write<T>(operation: () => Promise<T>) {
		if (hasWritten && delayMs > 0)
			await new Promise<void>((resolve) => setTimeout(resolve, delayMs))
		hasWritten = true

		try {
			return await operation()
		} catch (error) {
			if (!(error instanceof Error) || !isTransientWriteError(error))
				throw error

			if (delayMs > 0)
				await new Promise<void>((resolve) => setTimeout(resolve, delayMs))

			return operation()
		}
	}

	for (const track of new Map(
		tracks.map((song) => [song.videoId, song]),
	).values()) {
		let bucket: YouTubeFavoriteBucket | null = null

		try {
			if (!/^[A-Za-z0-9_-]{11}$/.test(track.videoId))
				throw new Error('无效的 YouTube 歌曲 ID')

			const tags = await deps.youtubeTagCache
				.load(track.videoId)
				.catch((error) => {
					log.warning(
						'vv.queue.tags_load_failed',
						{ 'youtube.video_id': track.videoId },
						error,
					)
				})

			bucket = resolveYouTubeFavoriteBucket(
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
				await write(() => deps.likeYouTubeSong(track.videoId, true))
				result.likedAdded++
				continue
			}

			let playlist = targets.get(bucket)

			if (!playlist) {
				playlists ??= await deps.getEditableYouTubePlaylists()
				playlist = findTargetYouTubePlaylist(playlists, bucket)

				if (!playlist) {
					playlist = await deps.createYouTubePlaylist({
						title: bucket,
						privacyStatus: 'PRIVATE',
					})

					result.createdPlaylists.push(bucket)
				}

				targets.set(bucket, playlist)
			}

			// Inclusion from the picker is video-specific and must not be reused across a batch.
			const target = {
				...playlist,
				containsSelectedVideos: undefined,
			}

			const added = await write(() =>
				deps.addSongToYouTubePlaylist(track, target),
			)

			if (added.status === 'duplicate') result.duplicateCount++
			else if (bucket === 'vocaloid') result.vocaloidAdded++
			else result.animeAdded++
		} catch (error) {
			result.failedCount++
			log.warning(
				'vv.queue.favorite_failed',
				{
					'youtube.video_id': track.videoId,
					'vv.bucket': bucket,
				},
				error,
			)

			if (result.failureReasons.length < 3) {
				const message = error instanceof Error ? error.message : '未知错误'

				const reason =
					message
						.replace(/^.*Caused by:\s*/s, '')
						.trim()
						.replace(/\s+/g, ' ')
						.slice(0, 120) || '未知错误'

				if (!result.failureReasons.includes(reason))
					result.failureReasons.push(reason)
			}
		}
	}

	return result
}
