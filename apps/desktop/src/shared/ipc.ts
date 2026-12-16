import type { LyricLine, LyricSpan } from '@bbplayer/splash'
import type {
	BilibiliFavoriteFolder,
	BilibiliQueueFavoriteResult,
	RadioQueueLength,
	UnifiedTrack,
	VVScene,
	VVSource,
	VVSourceFilter,
	WeeklyVocalRankResult,
	YouTubeBrowsePage,
	YouTubeCollectionItem,
	YouTubeQueueFavoriteResult,
	YouTubeShelf,
} from '@bbplayer/vv-core'

import type { CustomizableShortcutAction, ShortcutBindings } from './shortcuts'

export type { CustomizableShortcutAction, ShortcutBindings }

export const desktopBridgeKey = 'vvplayer'
export const mediaControlChannel = 'window:media-control'
export const overlayPlaybackChannel = 'overlay:playback-update'
export const overlayConfigChannel = 'overlay:config-update'
export const prepareQuitChannel = 'window:prepare-quit'
export const quitReadyChannel = 'window:quit-ready'

export type MediaControlAction = 'play-pause' | 'next' | 'prev'

export type RepeatMode = 'list' | 'one' | 'shuffle'

export interface BilibiliProfile {
	mid: number
	name: string
	avatarUrl: string
}

export interface YouTubeProfile {
	name: string
	handle: string | null
	avatarUrl: string | null
}

export interface AuthState {
	bilibili: BilibiliProfile | null
	youtube: YouTubeProfile | null
}

export interface DesktopSettings {
	radioQueueLength: RadioQueueLength
	volume: number
	playbackRate: number
	repeatMode: RepeatMode
	defaultScene: VVScene
	defaultSource: VVSourceFilter
	themeMode: 'aurora-dark' | 'midnight-oled' | 'mist-light'
	accentPreset: 'cover' | 'miku' | 'tianyi' | 'teto' | 'stardust' | 'kafu'
	podcastAutoResume: boolean
	podcastMinDurationSec: number
	closeToTray: boolean
	shortcuts: ShortcutBindings
}

export interface CachedAudioItem {
	uniqueKey: string
	track: UnifiedTrack
	fileName: string
	sizeBytes: number
	mimeType: string
	durationSec: number
	downloadedAt: number
}

export interface PlayTotals {
	count: number
	durationSec: number
}

export interface PlayHistoryEntry {
	id: string
	track: UnifiedTrack
	playedAt: number
	listenedSec: number
}

export interface PlayStatsSummary {
	totalPlays: number
	totalDurationSec: number
	sourceBreakdown: Record<VVSource, PlayTotals>
	sceneBreakdown: Record<UnifiedTrack['scene'], PlayTotals>
	topTracks: (PlayTotals & { track: UnifiedTrack })[]
	topArtists: (PlayTotals & { artistName: string })[]
	heatmap: (PlayTotals & { date: string })[]
}

export interface ResumePosition {
	uniqueKey: string
	track: UnifiedTrack
	positionSec: number
	durationSec: number
	isPodcast: boolean
	updatedAt: number
}

export interface BiliSubtitleTrackInfo {
	id: string
	language: string
	label: string
	url: string
	isAi: boolean
	isTranslation: boolean
}

export interface SubtitleCue {
	from: number
	to: number
	content: string
}

export type BackupRestoreMode = 'merge' | 'overwrite'

export interface BackupRestoreSummary {
	playlists: number
	lyricOverrides: number
	playEvents: number
	resumePositions: number
	tracks?: number
	mobileBackup?: boolean
	bilibiliAccountSynced: boolean
	youtubeAccountSynced: boolean
}

export interface WebDavConfig {
	url: string
	username: string
	remoteDir: string
	hasPassword: boolean
}

export interface WebDavBackupFile {
	fileName: string
	remotePath: string
	sizeBytes: number
	lastModified: string | null
}

export interface DiscoverHomeRequest {
	scene: VVScene
	source: VVSourceFilter
	refresh?: boolean
}

export interface DiscoverHomeResult {
	tracks: UnifiedTrack[]
	weeklyRank: WeeklyVocalRankResult | null
	youtubeShelves: YouTubeShelf[]
}

export interface ThemeFeedRequest {
	themeId: string
	source: VVSourceFilter
	page?: number
}

export interface SearchRequest {
	keyword: string
	scene: VVScene
	source: VVSourceFilter
	page?: number
	youtubeContinuation?: string | null
}

export interface SearchResult {
	tracks: UnifiedTrack[]
	youtubeShelves: YouTubeShelf[]
	nextBilibiliPage: number | null
	youtubeContinuation: string | null
}

export interface StreamResult {
	url: string
	duration: number
	mimeType: string
}

export interface RoamingRequest {
	scene: VVScene
	source: VVSourceFilter
	seedTracks?: UnifiedTrack[]
	queueLength?: RadioQueueLength
}

export interface SimilarRadioRequest {
	track: UnifiedTrack
	queueLength?: RadioQueueLength
}

export interface FavoriteFailure {
	source: VVSource
	uniqueKey: string
	message: string
}

export interface SmartFavoriteResult {
	bilibili: BilibiliQueueFavoriteResult
	youtube: YouTubeQueueFavoriteResult
	addedCount: number
	duplicateCount: number
	failedCount: number
	failures: FavoriteFailure[]
}

export type LyricProvider = 'netease' | 'qqmusic' | 'kugou'

export type LyricSource = LyricProvider | 'youtube' | 'custom'

export interface LyricCandidate {
	id: string
	title: string
	artist: string
	album: string
	/** Seconds. */
	duration: number
	provider: LyricProvider
	accesskey?: string
	songmid?: string
}

export interface ParsedLyrics {
	lines: LyricLine[]
	/** Added to the playback clock before comparing lyric timestamps. */
	offsetMs: number
	rawOriginal: string
	rawTranslated?: string
	rawRomanized?: string
	source: LyricSource | null
	isWordByWord: boolean
	plainText: string
	keywordUsed: string
}

export interface OverlayConfig {
	locked: boolean
	fontSize: number
	opacity: number
	showTranslation: boolean
}

export interface OverlayState extends OverlayConfig {
	visible: boolean
}

export interface OverlayPlaybackState {
	track: UnifiedTrack | null
	activeLine: LyricLine | null
	activeWordSpans: LyricSpan[]
	nextLine: LyricLine | null
	/** Seconds. */
	currentTime: number
	currentTimeMs: number
	lyricTimeMs: number
	isPlaying: boolean
}

export type CommentCursor = string | number | null

export interface UnifiedComment {
	id: string
	source: VVSource
	author: string
	avatarUrl: string | null
	content: string
	publishedTime: string
	likeCount: string
	replyCount: string
	isOwner: boolean
	liked?: boolean
	replyCursor?: string | number
	pinned?: boolean
}

export interface CommentPage {
	items: UnifiedComment[]
	nextCursor: CommentCursor
	hasMore: boolean
	total?: number
}

export interface LocalPlaylist {
	id: string
	name: string
	description: string
	tracks: UnifiedTrack[]
	createdAt: number
	updatedAt: number
}

export type BiliCollectionType = 'favorite' | 'season' | 'series'

export interface BiliCollection {
	id: number
	type: BiliCollectionType
	mid?: number
	title: string
	coverUrl: string | null
	description: string
	trackCount: number
}

export interface BiliPage<T> {
	items: T[]
	nextPage: number | null
	hasMore: boolean
	total?: number
}

export interface BiliTrackPage extends BiliPage<UnifiedTrack> {
	title: string
}

export interface BiliWatchLaterItem {
	aid: number
	progress: number
	track: UnifiedTrack
}

export interface BiliVideoPage {
	cid: number
	page: number
	part: string
	track: UnifiedTrack
}

export type YtmLibrarySection = 'likes' | 'playlists' | 'albums' | 'artists'

export type YtmPlaylistPrivacy = 'PRIVATE' | 'UNLISTED' | 'PUBLIC'

export interface YtmPlaylistItem {
	videoId: string
	setVideoId: string
}

export interface YtmCollectionPage extends YouTubeBrowsePage {
	browseId: string
	playlistItems: YtmPlaylistItem[]
}

export type ExternalPlaylistProvider =
	| 'netease'
	| 'qqmusic'
	| 'bilibili'
	| 'youtube'

export interface PlaylistImportResult {
	playlist: LocalPlaylist
	total: number
	matched: number
	unmatched: string[]
}

export interface VVPlayerBridge {
	auth: {
		getState(): Promise<AuthState>
		loginBilibili(): Promise<AuthState>
		importBilibiliCookie(cookie: string): Promise<AuthState>
		importYouTubeSession(input: string): Promise<AuthState>
		logoutBilibili(): Promise<AuthState>
		loginYouTube(): Promise<AuthState>
		logoutYouTube(): Promise<AuthState>
	}
	settings: {
		get(): Promise<DesktopSettings>
		update(patch: Partial<DesktopSettings>): Promise<DesktopSettings>
		getDataDir(): Promise<string>
		openDataDir(): Promise<void>
	}
	cache: {
		list(): Promise<{
			items: CachedAudioItem[]
			totalBytes: number
			cacheDir: string
		}>
		downloadTrack(track: UnifiedTrack): Promise<CachedAudioItem>
		downloadTracks(tracks: UnifiedTrack[]): Promise<{
			succeeded: number
			skipped: number
			failed: { title: string; error: string }[]
		}>
		remove(uniqueKey: string): Promise<void>
		clear(): Promise<void>
		openDir(): Promise<void>
	}
	stats: {
		recordPlayDuration(params: {
			track: UnifiedTrack
			listenedSec: number
		}): Promise<void>
		getSummary(days?: number): Promise<PlayStatsSummary>
		getHistory(params?: {
			keyword?: string
			limit?: number
		}): Promise<PlayHistoryEntry[]>
		clearHistory(): Promise<void>
	}
	podcast: {
		getResumePosition(uniqueKey: string): Promise<ResumePosition | null>
		saveResumePosition(params: {
			track: UnifiedTrack
			positionSec: number
			durationSec: number
			isPodcast?: boolean
		}): Promise<void>
		clearResumePosition(uniqueKey: string): Promise<void>
		listResumePositions(): Promise<ResumePosition[]>
	}
	subtitles: {
		getBiliSubtitles(track: UnifiedTrack): Promise<{
			tracks: BiliSubtitleTrackInfo[]
			activeTrackId: string | null
			cues: SubtitleCue[]
			lrc: string
		}>
		loadBiliSubtitleTrack(
			url: string,
		): Promise<{ cues: SubtitleCue[]; lrc: string }>
		exportLrc(params: {
			defaultFileName: string
			lrcContent: string
		}): Promise<{
			saved: boolean
			filePath?: string
		}>
	}
	backup: {
		exportLocal(): Promise<{
			saved: boolean
			filePath?: string
			sizeBytes?: number
		}>
		importLocal(
			mode: BackupRestoreMode,
		): Promise<{ imported: boolean; summary?: BackupRestoreSummary }>
		getWebDavConfig(): Promise<WebDavConfig>
		saveWebDavConfig(
			config: Omit<WebDavConfig, 'hasPassword'> & { password?: string },
		): Promise<void>
		testWebDav(): Promise<{ ok: boolean; message: string }>
		listWebDavBackups(): Promise<WebDavBackupFile[]>
		uploadWebDavBackup(): Promise<{ fileName: string; sizeBytes: number }>
		restoreWebDavBackup(params: {
			remotePath: string
			mode: BackupRestoreMode
		}): Promise<{
			imported: boolean
			summary: BackupRestoreSummary
		}>
	}
	discover: {
		getHome(params: DiscoverHomeRequest): Promise<DiscoverHomeResult>
		getThemeFeed(params: ThemeFeedRequest): Promise<SearchResult>
		getWeeklyRank(refresh?: boolean): Promise<WeeklyVocalRankResult>
	}
	search: {
		query(params: SearchRequest): Promise<SearchResult>
	}
	player: {
		resolveStreamUrl(track: UnifiedTrack): Promise<StreamResult>
		getImageProxyUrl(url: string): Promise<string>
		recordHistory(track: UnifiedTrack): Promise<void>
	}
	radio: {
		startRoaming(params: RoamingRequest): Promise<UnifiedTrack[]>
		startSimilarRadio(params: SimilarRadioRequest): Promise<UnifiedTrack[]>
	}
	favorite: {
		favoriteTracksSmart(tracks: UnifiedTrack[]): Promise<SmartFavoriteResult>
	}
	lyrics: {
		getForTrack(track: UnifiedTrack): Promise<ParsedLyrics>
		searchCandidates(params: {
			keyword: string
			provider?: LyricProvider | 'all'
		}): Promise<LyricCandidate[]>
		selectCandidate(params: {
			uniqueKey: string
			candidate: LyricCandidate
		}): Promise<ParsedLyrics>
		saveOverride(params: {
			uniqueKey: string
			rawOriginal: string
			rawTranslated?: string
			offsetMs?: number
		}): Promise<ParsedLyrics>
		setOffset(params: { uniqueKey: string; offsetMs: number }): Promise<void>
		resetOverride(uniqueKey: string): Promise<void>
	}
	overlay: {
		getState(): Promise<OverlayState>
		getPlayback(): Promise<OverlayPlaybackState | null>
		toggle(): Promise<OverlayState>
		setVisible(visible: boolean): Promise<OverlayState>
		setLocked(locked: boolean): Promise<OverlayState>
		updateConfig(patch: Partial<OverlayConfig>): Promise<OverlayState>
		pushPlayback(payload: OverlayPlaybackState): Promise<void>
		onPlaybackUpdate(cb: (state: OverlayPlaybackState) => void): () => void
		onConfigUpdate(cb: (state: OverlayState) => void): () => void
	}
	comments: {
		getMain(params: {
			track: UnifiedTrack
			sort?: 'hot' | 'time'
			cursor?: CommentCursor
		}): Promise<CommentPage>
		getReplies(params: {
			track: UnifiedTrack
			rootId: string
			cursor?: CommentCursor
		}): Promise<CommentPage>
		toggleLike(params: {
			track: UnifiedTrack
			commentId: string
			liked: boolean
		}): Promise<void>
	}
	library: {
		listLocalPlaylists(): Promise<LocalPlaylist[]>
		createLocalPlaylist(params: {
			name: string
			description?: string
		}): Promise<LocalPlaylist>
		updateLocalPlaylist(params: {
			id: string
			name?: string
			description?: string
		}): Promise<LocalPlaylist>
		deleteLocalPlaylist(id: string): Promise<void>
		addTracksToLocalPlaylist(params: {
			id: string
			tracks: UnifiedTrack[]
		}): Promise<LocalPlaylist>
		removeTrackFromLocalPlaylist(params: {
			id: string
			uniqueKey: string
		}): Promise<LocalPlaylist>
		reorderLocalPlaylistTrack(params: {
			id: string
			fromIndex: number
			toIndex: number
		}): Promise<LocalPlaylist>
		getBiliFavorites(): Promise<BilibiliFavoriteFolder[]>
		getBiliFavoriteTracks(params: {
			mediaId: number
			page?: number
		}): Promise<BiliTrackPage>
		getBiliCollections(page?: number): Promise<BiliPage<BiliCollection>>
		getBiliCollectionTracks(params: {
			id: number
			type: BiliCollectionType | 11 | 21
			mid?: number
			page?: number
		}): Promise<BiliTrackPage>
		getBiliWatchLater(): Promise<BiliWatchLaterItem[]>
		removeBiliWatchLater(aid: number): Promise<void>
		getBiliVideoPages(bvid: string): Promise<BiliVideoPage[]>
		getYtmLibrarySection(section: YtmLibrarySection): Promise<YtmCollectionPage>
		getYtmCollectionDetail(params: {
			browseId: string
			params?: string
			continuation?: string | null
		}): Promise<YtmCollectionPage>
		getYtmEditablePlaylists(): Promise<YouTubeCollectionItem[]>
		createYtmPlaylist(params: {
			title: string
			description?: string
			privacy?: YtmPlaylistPrivacy
			videoIds?: string[]
		}): Promise<YouTubeCollectionItem>
		editYtmPlaylist(params: {
			playlistId: string
			title?: string
			description?: string
			addVideoIds?: string[]
			removeItems?: YtmPlaylistItem[]
		}): Promise<void>
	}
	externalImport: {
		importPlaylist(params: {
			input: string
			providerHint?: 'auto' | ExternalPlaylistProvider
			playlistName?: string
		}): Promise<PlaylistImportResult>
	}
	window: {
		minimize(): Promise<void>
		toggleMaximize(): Promise<boolean>
		close(): Promise<void>
		onMediaControl(cb: (action: MediaControlAction) => void): () => void
		onPrepareQuit(cb: () => void): () => void
		confirmQuitReady(): void
	}
}

type RequestGroups = Omit<VVPlayerBridge, 'window' | 'overlay'> & {
	overlay: Omit<
		VVPlayerBridge['overlay'],
		'onPlaybackUpdate' | 'onConfigUpdate'
	>
	window: Omit<
		VVPlayerBridge['window'],
		'onMediaControl' | 'onPrepareQuit' | 'confirmQuitReady'
	>
}

export type IpcChannel = {
	[
		Group in keyof RequestGroups
	]: `${Group}:${keyof RequestGroups[Group] & string}`
}[keyof RequestGroups]

type IpcMethod<Channel extends IpcChannel> =
	Channel extends `${infer Group extends keyof RequestGroups}:${infer Method}`
		? RequestGroups[Group][Method & keyof RequestGroups[Group]]
		: never

export type IpcArgs<Channel extends IpcChannel> = Parameters<IpcMethod<Channel>>

export type IpcResult<Channel extends IpcChannel> = Awaited<
	ReturnType<IpcMethod<Channel>>
>

declare global {
	interface Window {
		vvplayer: VVPlayerBridge
	}
}
