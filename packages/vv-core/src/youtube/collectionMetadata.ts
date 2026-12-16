import type { YouTubeCollectionItem } from '../types/media.ts'

/** Localized responses can already include the collection type. */
export function formatYouTubeCollectionSubtitle(
	item: Pick<YouTubeCollectionItem, 'kind' | 'subtitle'>,
): string {
	const subtitle = item.subtitle.trim()

	const kindLabel =
		item.kind === 'artist' ? '歌手' : item.kind === 'album' ? '专辑' : '歌单'

	if (!subtitle) return kindLabel

	if (
		/^(?:音乐人|歌手|artist|播放列表|歌单|playlist|专辑|album|单曲|single|ep)(?=$|[\s•·])/i.test(
			subtitle,
		)
	)
		return subtitle

	return `${kindLabel} · ${subtitle}`
}
