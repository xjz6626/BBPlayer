export type VVSource = 'bilibili' | 'youtube'

export type VVSourceFilter = 'all' | VVSource

export type VVScene = 'all' | 'vocaloid_cn' | 'vocaloid_jp' | 'anime'

export interface UnifiedTrack {
	uniqueKey: string
	source: VVSource
	title: string
	artistName: string
	artistId?: string
	artistAvatarUrl?: string | null
	coverUrl: string | null
	duration: number
	scene: Exclude<VVScene, 'all'> | 'other'
	score: number
	badges: string[]
	viewCountText?: string
	bilibiliTrack?: BilibiliTrack
	youtubeSong?: YouTubeSongItem
}

export interface BilibiliTrack {
	uniqueKey: string
	title: string
	artist?: {
		name: string
		remoteId?: string | null
		avatarUrl?: string | null
	} | null
	coverUrl: string | null
	duration: number
	bilibiliMetadata: {
		bvid: string
		cid?: number | null
		isMultiPage?: boolean
		videoIsValid?: boolean
	}
}

export interface BilibiliVideoDetails {
	bvid: string
	title: string
	pic: string
	duration: number
	owner: {
		mid: number
		name: string
		face: string
	}
	cid: number | null
	pages?: readonly { cid: number }[]
	tid?: number
	tid_v2?: number
	tname?: string
	tname_v2?: string
}

export type YouTubeMediaKind = 'song' | 'mv' | 'short' | 'live'

export interface YouTubeSongItem {
	videoId: string
	title: string
	artistName: string
	artistUrl: string
	coverUrl: string | null
	duration: number
	kind: 'song'
	artistChannelId?: string
	artistAvatarUrl?: string | null
	publishedTimeText?: string
	publishedAtEstimate?: number
	viewCountText?: string
	mediaKind?: YouTubeMediaKind
	likeStatus?: string
	section?: string
	album?: string
	subtitle?: string
	keywords?: string[]
	sourceTitle?: string
	description?: string
}

export interface YouTubeCollectionItem {
	kind: 'playlist' | 'album' | 'artist'
	browseId: string
	title: string
	coverUrl: string | null
	subtitle: string
	section?: string
	params?: string
	owned?: boolean
	editable?: boolean
	containsSelectedVideos?: 'ALL' | 'SOME' | 'NONE'
	privacyStatus?: 'PRIVATE' | 'UNLISTED' | 'PUBLIC'
}

export type YouTubeEditablePlaylist = YouTubeCollectionItem & {
	kind: 'playlist'
} & ({ owned: true } | { editable: true })

export type YouTubeItem = YouTubeSongItem | YouTubeCollectionItem

export interface YouTubeShelf {
	title: string
	items: YouTubeItem[]
	moreBrowseId?: string
	moreParams?: string
}

export interface YouTubeChip {
	label: string
	browseId: string
	params?: string
	selected?: boolean
}

export interface YouTubeBrowsePage {
	header?: {
		title: string
		subtitle: string
		coverUrl: string | null
		saved?: boolean
	}
	shelves: YouTubeShelf[]
	chips: YouTubeChip[]
	items: YouTubeItem[]
	continuation: string | null
}

export type WeeklyVocalRankItemType = 'rank' | 'super-hit' | 'op' | 'ed'

export interface WeeklyVocalRankItem {
	id: string
	section: string
	type: WeeklyVocalRankItemType
	label: string
	rank?: number
	bvid: string
	title: string
	detail?: BilibiliVideoDetails
}

export interface WeeklyVocalRankSection {
	title: string
	entries: WeeklyVocalRankItem[]
}

export interface WeeklyVocalRankResult {
	video: {
		aid: number
		bvid: string
		title: string
		cover: string
		pubdate: number
		issue?: number
	}
	commentAuthor?: string
	sections: WeeklyVocalRankSection[]
	total: number
}
