/** Keep the public numeric route contract even though the UI has three main tabs. */
export enum Tabs {
	Local = 0,
	Favorite = 1,
	Collection = 2,
	MultiPage = 3,
	YouTube = 4,
}

export type BilibiliLibraryTab = 'favorite' | 'collection' | 'multiPage'

export function resolveLibraryTab(
	tab: string,
	supportsYouTube: boolean,
): { index: number; bilibiliTab: BilibiliLibraryTab } | null {
	switch (tab) {
		case '0':
			return { index: 0, bilibiliTab: 'favorite' }
		case '1':
			return { index: 1, bilibiliTab: 'favorite' }
		case '2':
			return { index: 1, bilibiliTab: 'collection' }
		case '3':
			return { index: 1, bilibiliTab: 'multiPage' }
		case '4':
			return { index: supportsYouTube ? 2 : 0, bilibiliTab: 'favorite' }
		default:
			return null
	}
}
