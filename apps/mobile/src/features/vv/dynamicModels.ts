import type { UnifiedMusicTrack } from '@/features/vv/types'
import type { YouTubeCollectionItem } from '@/features/youtube/types'
import type { BilibiliDynamicItem } from '@/types/apis/bilibili-dynamic'

export type DynamicSourceTab = 'all' | 'bilibili' | 'youtube'

export interface UnifiedFollowedCreator {
	key: string
	source: 'bilibili' | 'youtube'
	id: string
	name: string
	avatarUrl: string | null
	bilibiliMid?: number
	youtubeBrowseId?: string
}

export interface UnifiedDynamicEntry {
	id: string
	source: 'bilibili' | 'youtube'
	authorId: string
	authorName: string
	authorAvatarUrl: string | null
	publishedAtMs: number
	timeDisplay: string
	actionText: string
	textContent: string
	mediaKind: 'song' | 'mv' | 'album' | 'video'
	viewCountText?: string
	badges: string[]
	track?: UnifiedMusicTrack
	collection?: YouTubeCollectionItem
	rawBilibili?: BilibiliDynamicItem
}

export interface UnifiedDynamicPage {
	items: UnifiedDynamicEntry[]
	continuation: string | null
	/** Includes intermediate cursors consumed by automatic page filling. */
	consumedCursors: string[]
}
