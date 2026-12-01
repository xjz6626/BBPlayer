import type { YouTubeMusicAccount, YouTubeMusicSong } from '@bbplayer/orpheus'

export type { YouTubeMusicAccount, YouTubeMusicSong }

export type YouTubeSongItem = YouTubeMusicSong & {
	kind: 'song'
	likeStatus?: string
	section?: string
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
}

export type YouTubeItem = YouTubeSongItem | YouTubeCollectionItem

export interface YouTubeBrowsePage {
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
