import {
	arrangeVVTracks,
	collectionDiscoverShelves,
	composeRadioQueue,
	extractMissingSingerTags,
	favoriteBilibiliQueueTracks,
	favoriteYouTubeQueueTracks,
	getVVDiscoverTag,
	getVVDiscoverTags,
	getWeeklyTracks,
	isBilibiliMusicVideo,
	matchTasteTags,
	needsSceneRecall,
	normalizeRadioQueueLength,
	pickRadioSeeds,
	toUnifiedYouTubeTrack,
	type QueueFavoriteOptions,
	type RadioQueueLength,
	type RecentSeed,
	type UnifiedTrack,
	type VVScene,
	type VVSource,
	type VVSourceFilter,
	type VVTasteProfile,
	type YouTubeBrowsePage,
} from '@bbplayer/vv-core'

import type {
	DiscoverHomeRequest,
	DiscoverHomeResult,
	FavoriteFailure,
	RoamingRequest,
	SearchRequest,
	SearchResult,
	SimilarRadioRequest,
	SmartFavoriteResult,
	ThemeFeedRequest,
} from '../shared/ipc'

import type { DesktopAuth } from './auth'
import {
	toBilibiliSearchTrack,
	toBilibiliTrack,
	type BilibiliClient,
} from './bilibili'
import type { Logger } from './logger'
import type { DesktopStorage } from './storage'
import { youtubeSongs, type YouTubeClient } from './youtube'

const SOURCE_LIST: readonly VVSource[] = ['bilibili', 'youtube']
const SEED_MAX_AGE = 30 * 24 * 60 * 60 * 1000

function includesSource(filter: VVSourceFilter, source: VVSource) {
	return filter === 'all' || filter === source
}

function errorMessage(error: Error | string) {
	return error instanceof Error ? error.message : error
}

function trackId(track: UnifiedTrack) {
	return track.source === 'bilibili'
		? track.bilibiliTrack?.bilibiliMetadata.bvid
		: track.youtubeSong?.videoId
}

function addSingerBadges(track: UnifiedTrack) {
	const tags = extractMissingSingerTags({
		title: track.title,
		artistName: track.artistName,
		sourceTitle: track.youtubeSong?.sourceTitle,
		album: track.youtubeSong?.album,
		subtitle: track.youtubeSong?.subtitle,
		keywords: track.youtubeSong?.keywords,
		description: track.youtubeSong?.description,
	})

	return {
		...track,
		badges: [...new Set([...track.badges, ...tags.map((tag) => tag.name)])],
	}
}

function pageNumber(page = 1) {
	if (!Number.isSafeInteger(page) || page < 1 || page > 100)
		throw new Error('Invalid page number')

	return page
}

export class DesktopServices {
	private favoriteWrites = Promise.resolve()

	constructor(
		private readonly auth: DesktopAuth,
		private readonly bilibili: BilibiliClient,
		private readonly youtube: YouTubeClient,
		private readonly storage: DesktopStorage,
		private readonly log: Logger,
	) {}

	private tasteProfile(): VVTasteProfile {
		const history = this.storage.getHistory().slice(0, 20)

		return {
			topArtistNames: new Set(history.map(({ track }) => track.artistName)),
			topTagIds: [
				...new Set(
					history.flatMap(({ track }) =>
						matchTasteTags(`${track.title} ${track.artistName}`),
					),
				),
			],
		}
	}

	private async optional<T>(event: string, request: Promise<T>) {
		try {
			return await request
		} catch (error) {
			this.log(
				'warn',
				event,
				errorMessage(error instanceof Error ? error : String(error)),
			)

			return null
		}
	}

	async getDiscoverHome({
		scene,
		source,
	}: DiscoverHomeRequest): Promise<DiscoverHomeResult> {
		const [recommendations, weeklyRank, youtubeHome] = await Promise.all([
			includesSource(source, 'bilibili')
				? this.optional(
						'bilibili_recommendations_failed',
						this.bilibili.getMusicRecommendations(),
					)
				: null,
			includesSource(source, 'bilibili')
				? this.optional(
						'bilibili_weekly_rank_failed',
						this.bilibili.getWeeklyVocalRank(false),
					)
				: null,
			includesSource(source, 'youtube')
				? this.optional(
						'youtube_home_failed',
						this.youtube.getHomeAndReleases(),
					)
				: null,
		])

		const tracks = [
			...(recommendations ?? []),
			...getWeeklyTracks(weeklyRank ?? undefined),
			...youtubeSongs(youtubeHome?.items ?? []).map(toUnifiedYouTubeTrack),
		]

		const missingSources = SOURCE_LIST.filter(
			(provider) =>
				includesSource(source, provider) &&
				needsSceneRecall(
					tracks.filter((track) => track.source === provider),
					scene,
				),
		)

		const fallback = await Promise.all(
			missingSources.map((provider) => this.publicTracks(scene, provider)),
		)

		tracks.push(...fallback.flat())

		return {
			tracks: arrangeVVTracks(tracks, scene, source, this.tasteProfile()).map(
				addSingerBadges,
			),
			weeklyRank,
			youtubeShelves: collectionDiscoverShelves(youtubeHome?.shelves ?? []),
		}
	}

	private async publicTracks(scene: VVScene, source: VVSource) {
		const tags = getVVDiscoverTags(scene)

		const selected =
			scene === 'all'
				? tags.filter((tag) =>
						['luotianyi', 'vocaloid-jp', 'anisong'].includes(tag.id),
					)
				: tags.slice(0, 3)

		const feeds = await Promise.all(
			selected.map((tag) =>
				this.optional(
					`${source}_public_discover_failed`,
					this.getThemeFeed({ themeId: tag.id, source }),
				),
			),
		)

		return feeds.flatMap((feed) => feed?.tracks ?? [])
	}

	getThemeFeed({ themeId, source, page }: ThemeFeedRequest) {
		const theme = getVVDiscoverTag(themeId)

		if (!theme) throw new Error('Unknown discovery theme')

		const number = pageNumber(page)

		return this.searchSources(
			theme.scene,
			source,
			theme.bilibiliQuery,
			theme.youtubeQuery,
			number,
			null,
			theme.bilibiliVocalZoneOnly,
			number,
		)
	}

	searchUnified({
		keyword,
		scene,
		source,
		page,
		youtubeContinuation,
	}: SearchRequest) {
		const query = keyword.trim()

		if (!query || query.length > 500) throw new Error('Invalid search keyword')

		if (youtubeContinuation && youtubeContinuation.length > 50_000)
			throw new Error('Invalid YouTube continuation')

		const number = pageNumber(page)

		return this.searchSources(
			scene,
			source,
			query,
			query,
			youtubeContinuation && page === undefined && source === 'all'
				? null
				: number,
			youtubeContinuation ?? null,
			false,
			youtubeContinuation ? 1 : number,
		)
	}

	private async searchYouTubePage(
		keyword: string,
		page: number,
		continuation: string | null,
	): Promise<YouTubeBrowsePage> {
		let result = await this.youtube.searchRich(keyword, continuation)
		const seen = new Set<string>()

		for (let index = 1; index < page; index++) {
			const token = result.continuation

			if (!token || seen.has(token))
				return { items: [], shelves: [], chips: [], continuation: null }
			seen.add(token)
			result = await this.youtube.searchRich(keyword, token)
		}

		return result
	}

	private async searchSources(
		scene: VVScene,
		source: VVSourceFilter,
		bilibiliQuery: string,
		youtubeQuery: string,
		bilibiliPage: number | null,
		continuation: string | null,
		vocalZoneOnly: boolean,
		youtubePage: number | null,
	): Promise<SearchResult> {
		const searchBilibili =
			bilibiliPage !== null && includesSource(source, 'bilibili')

		const searchYouTube =
			youtubePage !== null && includesSource(source, 'youtube')

		const [bilibili, youtube] = await Promise.allSettled([
			searchBilibili
				? this.bilibili.searchVideos(bilibiliQuery, bilibiliPage, vocalZoneOnly)
				: null,
			searchYouTube
				? this.searchYouTubePage(youtubeQuery, youtubePage, continuation)
				: null,
		])

		if (bilibili.status === 'rejected')
			this.log('warn', 'bilibili_search_failed', errorMessage(bilibili.reason))

		if (youtube.status === 'rejected')
			this.log('warn', 'youtube_search_failed', errorMessage(youtube.reason))

		const biliResult = bilibili.status === 'fulfilled' ? bilibili.value : null
		const ytResult = youtube.status === 'fulfilled' ? youtube.value : null

		if (!biliResult && !ytResult) {
			if (bilibili.status === 'rejected') throw bilibili.reason

			if (youtube.status === 'rejected') throw youtube.reason
		}

		const tracks = [
			...(biliResult?.videos ?? []).map(toBilibiliSearchTrack),
			...youtubeSongs(ytResult?.items ?? []).map(toUnifiedYouTubeTrack),
		]

		return {
			tracks: arrangeVVTracks(
				tracks,
				scene,
				source,
				this.tasteProfile(),
				tracks.length,
			).map(addSingerBadges),
			nextBilibiliPage: biliResult?.nextPage ?? null,
			youtubeContinuation: ytResult?.continuation ?? null,
			youtubeShelves: ytResult?.shelves ?? [],
		}
	}

	private async bilibiliFavoriteSeeds() {
		const folders = await this.bilibili.getAllFavoriteFolders()
		const all: UnifiedTrack[] = []

		for (let index = 0; index < folders.length; index += 4) {
			const batch = folders.slice(index, index + 4)

			const tracks = await Promise.all(
				batch.map(({ id }) =>
					this.optional(
						'bilibili_favorite_seed_folder_failed',
						this.bilibili.getFavoriteFolderTracks(id, 2),
					),
				),
			)

			all.push(...tracks.flatMap((result) => result ?? []))
		}

		return all
	}

	private async radioSeedPool(scene: VVScene, source: VVSourceFilter) {
		const [discover, bilibili, youtube] = await Promise.all([
			this.getDiscoverHome({ scene, source }),
			includesSource(source, 'bilibili') && this.auth.getBilibili()
				? this.optional(
						'bilibili_favorite_seeds_failed',
						this.bilibiliFavoriteSeeds(),
					)
				: null,
			includesSource(source, 'youtube') && this.auth.getYouTube()
				? this.optional(
						'youtube_library_seeds_failed',
						this.youtube.getLibrarySeedTracks(),
					)
				: null,
		])

		return [
			...this.storage.getHistory().map(({ track }) => track),
			...discover.tracks,
			...(bilibili ?? []),
			...(youtube ?? []).map(toUnifiedYouTubeTrack),
		].filter((track) => includesSource(source, track.source) && trackId(track))
	}

	private selectRadioSeeds(
		candidates: UnifiedTrack[],
		scene: VVScene,
		count: number,
	) {
		const lastUsed = this.storage.getRadioSeeds()

		const recentSeeds = Object.entries(lastUsed).flatMap<RecentSeed>(
			([key, usedAt]) => {
				const provider = key.split('::', 1)[0]

				if (provider !== 'bilibili' && provider !== 'youtube') return []

				const canonical =
					provider === 'bilibili' ? key.split('::', 2).join('::') : key

				return [{ key: canonical, source: provider, usedAt }]
			},
		)

		const seeds = pickRadioSeeds(candidates, { scene, recentSeeds, count })

		return [...seeds.bilibili, ...seeds.youtube]
	}

	async startRoaming({
		scene,
		source,
		seedTracks = [],
		queueLength,
	}: RoamingRequest) {
		const pool = await this.radioSeedPool(scene, source)

		const candidates = [
			...seedTracks.filter(
				(track) => includesSource(source, track.source) && trackId(track),
			),
			...pool,
		]

		const limit = normalizeRadioQueueLength(
			queueLength ?? this.storage.getSettings().radioQueueLength,
		)

		const seeds = this.selectRadioSeeds(
			candidates,
			scene,
			Math.ceil(limit / 10),
		)

		return this.radioQueue(seeds, scene, limit)
	}

	async startSimilarRadio({ track, queueLength }: SimilarRadioRequest) {
		if (!trackId(track)) throw new Error('Track has no provider ID')

		const scene = track.scene === 'other' ? 'all' : track.scene
		const otherSource = track.source === 'bilibili' ? 'youtube' : 'bilibili'

		const [match, pool] = await Promise.all([
			this.optional(
				'radio_cross_source_seed_failed',
				this.searchUnified({
					keyword: `${track.title} ${track.artistName}`.slice(0, 500),
					scene,
					source: otherSource,
				}),
			),
			this.radioSeedPool(scene, 'all'),
		])

		const limit = normalizeRadioQueueLength(
			queueLength ?? this.storage.getSettings().radioQueueLength,
		)

		const anchorId = trackId(track)

		const similar = pool.filter(
			(candidate) =>
				(candidate.source !== track.source ||
					trackId(candidate) !== anchorId) &&
				(scene === 'all' || candidate.scene === scene),
		)

		const matched = (match?.tracks ?? []).filter(
			(candidate) => scene === 'all' || candidate.scene === scene,
		)

		const candidates = [...matched, ...similar]

		const selected = this.selectRadioSeeds(
			candidates,
			scene,
			Math.ceil(limit / 20),
		)

		return this.radioQueue([track, ...selected], scene, limit)
	}

	private async radioQueue(
		seeds: UnifiedTrack[],
		scene: VVScene,
		length: RadioQueueLength,
	) {
		const related = await Promise.all(
			seeds.map(async (seed) => {
				const id = trackId(seed)

				if (!id) return []

				if (seed.source === 'bilibili') {
					const videos = await this.optional(
						'bilibili_radio_failed',
						this.bilibili.getRelatedVideos(id),
					)

					return (videos ?? []).flatMap((video) =>
						isBilibiliMusicVideo(video) ? [toBilibiliTrack(video)] : [],
					)
				}

				const songs = await this.optional(
					'youtube_radio_failed',
					this.youtube.getRadioTracks(id),
				)

				return (songs ?? []).map(toUnifiedYouTubeTrack)
			}),
		)

		const seedKeys = new Set(
			seeds.map((track) => `${track.source}:${trackId(track)}`),
		)

		const tracks = related
			.flat()
			.filter((track) => !seedKeys.has(`${track.source}:${trackId(track)}`))

		const now = Date.now()

		const recent = new Map(
			Object.entries(this.storage.getRadioSeeds()).filter(
				([, usedAt]) => now - usedAt <= SEED_MAX_AGE,
			),
		)

		for (const track of seeds) recent.set(track.uniqueKey, now)

		if (seeds.length) this.storage.setRadioSeeds(Object.fromEntries(recent))

		return composeRadioQueue(
			tracks.filter((track) => track.source === 'bilibili'),
			tracks.filter((track) => track.source === 'youtube'),
			seeds,
			scene,
			this.tasteProfile(),
			length,
		).map(addSingerBadges)
	}

	favoriteTracksSmart(tracks: UnifiedTrack[]) {
		const result = this.favoriteWrites.then(() => this.saveFavorites(tracks))
		this.favoriteWrites = result.then(
			() => undefined,
			(error: Error) => {
				this.log('error', 'favorite_queue_failed', error.message)
			},
		)

		return result
	}

	private async saveFavorites(
		tracks: UnifiedTrack[],
	): Promise<SmartFavoriteResult> {
		const sources = {
			bilibili: new Map<string, string>(),
			youtube: new Map<string, string>(),
		}

		const songs = new Map<string, NonNullable<UnifiedTrack['youtubeSong']>>()
		const failures: FavoriteFailure[] = []

		for (const track of tracks) {
			const id = trackId(track)

			if (!id) {
				failures.push({
					source: track.source,
					uniqueKey: track.uniqueKey,
					message: 'Track has no provider ID',
				})
				continue
			}

			sources[track.source].set(id, track.uniqueKey)

			if (track.source === 'youtube' && track.youtubeSong)
				songs.set(id, track.youtubeSong)
		}

		const options: QueueFavoriteOptions = {
			logger: (event, error) => {
				const message = errorMessage(
					error instanceof Error ? error : String(error),
				)

				this.log('warn', event.type, message)

				if (event.type === 'bilibili_folder_failed') {
					for (const uniqueKey of sources.bilibili.values())
						failures.push({ source: 'bilibili', uniqueKey, message })
				} else if (event.type === 'bilibili_favorite_failed') {
					failures.push({
						source: 'bilibili',
						uniqueKey: sources.bilibili.get(event.bvid) ?? event.bvid,
						message,
					})
				} else if (event.type === 'youtube_favorite_failed') {
					failures.push({
						source: 'youtube',
						uniqueKey: sources.youtube.get(event.videoId) ?? event.videoId,
						message,
					})
				}
			},
		}

		const [bilibili, youtube] = await Promise.all([
			favoriteBilibiliQueueTracks(
				[...sources.bilibili.keys()],
				{
					getFavoriteFolders: () => this.bilibili.getAllFavoriteFolders(),
					getFavoriteFolderVideoIds: (id) =>
						this.bilibili.getFavoriteFolderVideoIds(id),
					addVideoToFavoriteFolder: (bvid, id) =>
						this.bilibili.addVideoToFavoriteFolder(bvid, id),
				},
				options,
			),
			favoriteYouTubeQueueTracks(
				[...songs.values()],
				{
					loadPlayerTags: (id) =>
						this.auth.getYouTube()
							? this.youtube.getPlayerTags(id)
							: Promise.resolve(undefined),
					getEditableYouTubePlaylists: () =>
						this.youtube.getEditablePlaylists(),
					createYouTubePlaylist: (title) =>
						this.youtube.createPrivatePlaylist(title),
					addSongToYouTubePlaylist: (song, playlist) =>
						this.youtube.addVideoToPlaylist(playlist.browseId, song.videoId),
					likeYouTubeSong: (id) => this.youtube.likeVideo(id),
				},
				options,
			),
		])

		return {
			bilibili,
			youtube,
			addedCount:
				bilibili.addedCount +
				youtube.vocaloidAdded +
				youtube.animeAdded +
				youtube.likedAdded,
			duplicateCount: bilibili.duplicateCount + youtube.duplicateCount,
			failedCount: failures.length,
			failures,
		}
	}
}
