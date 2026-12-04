import type { YouTubeMusicAccount, YouTubeMusicSong } from '@bbplayer/orpheus'

export type { YouTubeMusicAccount, YouTubeMusicSong }

export type YouTubeMediaKind = 'song' | 'mv' | 'short' | 'live'

export type YouTubeSongItem = YouTubeMusicSong & {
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

export interface SubscribedArtistList {
	artists: YouTubeCollectionItem[]
	ids: Set<string>
	names: Set<string>
	avatarByChannelId: Map<string, string | null>
}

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

export type YouTubeTab =
	| 'recommendations'
	| 'subscriptions'
	| 'favorites'
	| 'playlists'
	| 'artists'
	| 'search'
