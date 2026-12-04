import {
	classifyVocalContent,
	type VocalContentInput,
} from '@/features/vv/classifier'
import { extractYouTubeChannelId } from '@/features/vv/playerTargets'
import type { YouTubeSongItem } from '@/features/youtube/types'
import type { BilibiliTrack } from '@/types/core/media'

export type VVScene = 'all' | 'cn_vocaloid' | 'jp_vocaloid' | 'anime'

export type MusicSourceFilter = 'all' | 'bilibili' | 'youtube'

export interface UnifiedMusicTrack {
	uniqueKey: string
	source: 'bilibili' | 'youtube'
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

export function toUnifiedBilibiliTrack(
	track: BilibiliTrack,
	metadata: Partial<VocalContentInput> = {},
): UnifiedMusicTrack {
	const classification = classifyVocalContent({
		...metadata,
		title: track.title,
		artistName: track.artist?.name,
		duration: track.duration,
	})

	return {
		// Preserve cid for multi-page tracks so highlighting and queue identity stay correct.
		uniqueKey: track.uniqueKey,
		source: 'bilibili',
		title: track.title,
		artistName: track.artist?.name ?? '未知作者',
		artistId: track.artist?.remoteId ?? undefined,
		artistAvatarUrl: track.artist?.avatarUrl,
		coverUrl: track.coverUrl,
		duration: track.duration,
		scene: classification.scene,
		score: classification.score,
		badges: classification.badges,
		bilibiliTrack: track,
	}
}

export function toUnifiedYouTubeTrack(
	song: YouTubeSongItem,
): UnifiedMusicTrack {
	const classification = classifyVocalContent({
		...song,
		keywords: [...(song.keywords ?? []), song.sourceTitle ?? ''],
	})

	const channelId =
		extractYouTubeChannelId(song.artistChannelId) ??
		extractYouTubeChannelId(song.artistUrl) ??
		undefined

	return {
		uniqueKey: `youtube::${song.videoId}`,
		source: 'youtube',
		title: song.title,
		artistName: song.artistName || '未知歌手',
		artistId: channelId,
		artistAvatarUrl: song.artistAvatarUrl,
		coverUrl: song.coverUrl,
		duration: song.duration,
		scene: classification.scene,
		score: classification.score,
		badges: classification.badges,
		viewCountText: song.viewCountText,
		youtubeSong: song,
	}
}
