import type {
	YouTubeCollectionItem,
	YouTubeEditablePlaylist,
} from '../types/media.ts'

export function editablePlaylistId(browseId: string): string | null {
	const id = browseId.replace(/^VL/, '').trim()

	return id && /^[A-Za-z0-9_-]+$/.test(id) && !/^(?:LM|SE|SS|WL|RD.*)$/.test(id)
		? id
		: null
}

export function isEditableYouTubePlaylist(
	item: YouTubeCollectionItem,
): item is YouTubeEditablePlaylist {
	return (
		item.kind === 'playlist' &&
		!!editablePlaylistId(item.browseId) &&
		(item.owned === true ||
			(item.browseId.startsWith('VLPL') && item.editable === true))
	)
}
