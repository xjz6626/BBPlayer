import { create } from 'zustand'

import type { YouTubeCommentItem } from '@/features/youtube/youtubeComments'

interface PlayerCommentsPaneState {
	/** 宽屏播放器的评论侧边面板是否展开。 */
	isOpen: boolean
	/** 正在查看的评论回复楼层；为 null 时显示评论列表。 */
	replyId: number | null
	youtubeReply: { continuation: string; rootComment: YouTubeCommentItem } | null
	openYouTubeReply: (rootComment: YouTubeCommentItem) => void
	toggle: () => void
	close: () => void
	openReply: (rpid: number) => void
	closeReply: () => void
}

export const usePlayerCommentsPaneStore = create<PlayerCommentsPaneState>(
	(set) => ({
		isOpen: false,
		replyId: null,
		youtubeReply: null,

		toggle: () =>
			set((state) => ({
				isOpen: !state.isOpen,
				replyId: null,
				youtubeReply: null,
			})),
		close: () => set({ isOpen: false, replyId: null, youtubeReply: null }),
		openReply: (rpid) => set({ replyId: rpid, youtubeReply: null }),
		openYouTubeReply: (rootComment) => {
			if (rootComment.replyContinuation)
				set({
					replyId: null,
					youtubeReply: {
						continuation: rootComment.replyContinuation,
						rootComment,
					},
				})
		},
		closeReply: () => set({ replyId: null, youtubeReply: null }),
	}),
)
