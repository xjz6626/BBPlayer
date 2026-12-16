import type {
	UnifiedTrack,
	YouTubeCollectionItem,
	YouTubeEditablePlaylist,
	YouTubeSongItem,
} from '../types/media.ts'
import { isEditableYouTubePlaylist } from '../youtube/playlistLogic.ts'

import { classifyVocalContent } from './classifier.ts'
import type { YouTubePlayerTags } from './singerTags.ts'

type YouTubePlaylistBucket = 'vocaloid' | 'anime'

export type YouTubeFavoriteBucket = YouTubePlaylistBucket | 'liked'

type FavoriteWriteStatus = 'added' | 'duplicate'

export function resolveYouTubeFavoriteBucket(
	scene: UnifiedTrack['scene'],
): YouTubeFavoriteBucket {
	if (scene === 'vocaloid_cn' || scene === 'vocaloid_jp') return 'vocaloid'

	return scene === 'anime' ? 'anime' : 'liked'
}

export function findTargetYouTubePlaylist(
	playlists: readonly YouTubeCollectionItem[],
	bucket: YouTubeFavoriteBucket,
): YouTubeEditablePlaylist | undefined {
	if (bucket === 'liked') return undefined
	let fallback: YouTubeEditablePlaylist | undefined

	for (const playlist of playlists) {
		if (!isEditableYouTubePlaylist(playlist)) continue
		const name = playlist.title.trim().toLowerCase()

		if (name === bucket) return playlist

		if (bucket === 'anime' && name === 'anmie') fallback ??= playlist
	}

	return fallback
}

export interface BilibiliFavoriteFolder {
	id: number
	title: string
	attr?: number
}

/** Match the mobile client's default folder selection. */
export function findDefaultBilibiliFavoriteFolder(
	folders: readonly BilibiliFavoriteFolder[],
): BilibiliFavoriteFolder | undefined {
	return folders.find(({ attr = 0 }) => (attr & 2) === 0) ?? folders[0]
}

export interface YouTubeFavoriteApi {
	loadPlayerTags?: (videoId: string) => Promise<YouTubePlayerTags | undefined>
	getEditableYouTubePlaylists: () => Promise<readonly YouTubeCollectionItem[]>
	createYouTubePlaylist: (
		title: YouTubePlaylistBucket,
		privacyStatus: 'PRIVATE',
	) => Promise<YouTubeEditablePlaylist>
	addSongToYouTubePlaylist: (
		song: YouTubeSongItem,
		playlist: YouTubeEditablePlaylist,
	) => Promise<{ status: FavoriteWriteStatus }>
	likeYouTubeSong: (videoId: string, liked: true) => Promise<void>
}

export interface BilibiliFavoriteApi {
	getFavoriteFolders: () => Promise<readonly BilibiliFavoriteFolder[]>
	getFavoriteFolderVideoIds: (folderId: number) => Promise<readonly string[]>
	addVideoToFavoriteFolder: (
		bvid: string,
		folderId: number,
	) => Promise<{ status: FavoriteWriteStatus }>
}

export type QueueFavoriteEvent =
	| { type: 'youtube_tags_failed'; videoId: string }
	| {
			type: 'youtube_favorite_failed'
			videoId: string
			bucket?: YouTubeFavoriteBucket
	  }
	| { type: 'bilibili_folder_failed' }
	| { type: 'bilibili_favorite_failed'; bvid: string }

export interface QueueFavoriteOptions {
	logger?: (event: QueueFavoriteEvent, cause: unknown) => void
	waitBeforeRetry?: () => Promise<void>
}

interface FavoriteFailures {
	failedCount: number
	failureReasons: string[]
}

export interface YouTubeQueueFavoriteResult extends FavoriteFailures {
	vocaloidAdded: number
	animeAdded: number
	likedAdded: number
	duplicateCount: number
	createdPlaylists: YouTubePlaylistBucket[]
}

export interface BilibiliQueueFavoriteResult extends FavoriteFailures {
	folderTitle?: string
	addedCount: number
	duplicateCount: number
}

function isTransientError(error: Error): boolean {
	const { message } = error

	if (
		/\b(?:400|401|403)\b|permission|forbidden|unauthorized|not allowed|sign.?in|log.?in|validation|invalid|权限|无权|登录|无效|只读/i.test(
			message,
		)
	)
		return false

	return /\b(?:429|5\d{2})\b|too many requests|network (?:error|request failed)|fetch failed|failed to fetch|unable to (?:resolve host|connect)|failed to connect|unknownhostexception|connectexception|sockettimeout(?:exception)?|socket closed|connection (?:reset|refused|closed|abort)|timed out|\btimeout\b|\b(?:ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN)\b/i.test(
		message,
	)
}

async function retryOnce<T>(
	operation: (retry: boolean) => Promise<T>,
	waitBeforeRetry?: () => Promise<void>,
): Promise<T> {
	try {
		return await operation(false)
	} catch (error) {
		if (!(error instanceof Error) || !isTransientError(error)) throw error
		await waitBeforeRetry?.()

		return operation(true)
	}
}

function recordFailure(
	result: FavoriteFailures,
	count: number,
	cause: unknown,
) {
	result.failedCount += count
	const message = cause instanceof Error ? cause.message : ''

	const reason =
		message
			.replace(/^.*Caused by:\s*/s, '')
			.trim()
			.replace(/\s+/g, ' ')
			.slice(0, 120) || '未知错误'

	if (
		result.failureReasons.length < 3 &&
		!result.failureReasons.includes(reason)
	)
		result.failureReasons.push(reason)
}

export async function favoriteYouTubeQueueTracks(
	tracks: readonly YouTubeSongItem[],
	api: YouTubeFavoriteApi,
	{ logger, waitBeforeRetry }: QueueFavoriteOptions = {},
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

	let playlists: readonly YouTubeCollectionItem[] | undefined
	const targets = new Map<YouTubePlaylistBucket, YouTubeEditablePlaylist>()

	for (const track of new Map(
		tracks.map((song) => [song.videoId, song]),
	).values()) {
		const { videoId } = track
		let bucket: YouTubeFavoriteBucket | undefined

		try {
			if (!/^[A-Za-z0-9_-]{11}$/.test(videoId))
				throw new Error('无效的 YouTube 歌曲 ID')

			const tags = await api.loadPlayerTags?.(videoId).catch((error) => {
				logger?.({ type: 'youtube_tags_failed', videoId }, error)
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
				await retryOnce(
					() => api.likeYouTubeSong(videoId, true),
					waitBeforeRetry,
				)
				result.likedAdded++
				continue
			}

			const playlistBucket = bucket
			let playlist = targets.get(playlistBucket)

			if (!playlist) {
				playlists ??= await retryOnce(
					() => api.getEditableYouTubePlaylists(),
					waitBeforeRetry,
				)
				playlist = findTargetYouTubePlaylist(playlists, playlistBucket)

				if (!playlist) {
					playlist = await retryOnce(async (retry) => {
						// A lost response can follow a successful create.
						if (retry) {
							playlists = await api.getEditableYouTubePlaylists()

							const existing = findTargetYouTubePlaylist(
								playlists,
								playlistBucket,
							)

							if (existing) return existing
						}

						const created = await api.createYouTubePlaylist(
							playlistBucket,
							'PRIVATE',
						)

						result.createdPlaylists.push(playlistBucket)

						return created
					}, waitBeforeRetry)
				}

				targets.set(playlistBucket, playlist)
			}

			// Picker inclusion applies only to the video selected when it was loaded.
			const target = { ...playlist, containsSelectedVideos: undefined }

			const added = await retryOnce(
				() => api.addSongToYouTubePlaylist(track, target),
				waitBeforeRetry,
			)

			if (added.status === 'duplicate') result.duplicateCount++
			else if (bucket === 'vocaloid') result.vocaloidAdded++
			else result.animeAdded++
		} catch (error) {
			logger?.({ type: 'youtube_favorite_failed', videoId, bucket }, error)
			recordFailure(result, 1, error)
		}
	}

	return result
}

export async function favoriteBilibiliQueueTracks(
	videoIds: readonly string[],
	api: BilibiliFavoriteApi,
	{ logger, waitBeforeRetry }: QueueFavoriteOptions = {},
): Promise<BilibiliQueueFavoriteResult> {
	const result: BilibiliQueueFavoriteResult = {
		addedCount: 0,
		duplicateCount: 0,
		failedCount: 0,
		failureReasons: [],
	}

	const bvids = new Set(videoIds)

	if (!bvids.size) return result

	let folder: BilibiliFavoriteFolder
	let existing: Set<string>

	try {
		const folders = await retryOnce(
			() => api.getFavoriteFolders(),
			waitBeforeRetry,
		)

		const target = findDefaultBilibiliFavoriteFolder(folders)

		if (!target) throw new Error('还没有可用的收藏夹')
		folder = target
		result.folderTitle = folder.title
		existing = new Set(
			await retryOnce(
				() => api.getFavoriteFolderVideoIds(folder.id),
				waitBeforeRetry,
			),
		)
	} catch (error) {
		logger?.({ type: 'bilibili_folder_failed' }, error)
		recordFailure(result, bvids.size, error)

		return result
	}

	for (const bvid of bvids) {
		if (existing.has(bvid)) {
			result.duplicateCount++
			continue
		}

		try {
			const { status } = await retryOnce(
				() => api.addVideoToFavoriteFolder(bvid, folder.id),
				waitBeforeRetry,
			)

			if (status === 'duplicate') result.duplicateCount++
			else result.addedCount++
		} catch (error) {
			logger?.({ type: 'bilibili_favorite_failed', bvid }, error)
			recordFailure(result, 1, error)
		}
	}

	return result
}

export interface QueueFavoriteApis {
	bilibili: BilibiliFavoriteApi
	youtube: YouTubeFavoriteApi
}

export interface QueueFavoriteResult {
	bilibili: BilibiliQueueFavoriteResult
	youtube: YouTubeQueueFavoriteResult
}

export async function favoriteQueueTracks(
	tracks: readonly UnifiedTrack[],
	apis: QueueFavoriteApis,
	options?: QueueFavoriteOptions,
): Promise<QueueFavoriteResult> {
	const bvids: string[] = []
	const songs: YouTubeSongItem[] = []

	for (const track of tracks) {
		if (track.source === 'bilibili' && track.bilibiliTrack)
			bvids.push(track.bilibiliTrack.bilibiliMetadata.bvid)

		if (track.source === 'youtube' && track.youtubeSong)
			songs.push(track.youtubeSong)
	}

	const [bilibili, youtube] = await Promise.all([
		favoriteBilibiliQueueTracks(bvids, apis.bilibili, options),
		favoriteYouTubeQueueTracks(songs, apis.youtube, options),
	])

	return { bilibili, youtube }
}
