import type { YouTubeCollectionItem } from '@/features/youtube/types'
import { YouTubeCollectionView } from '@/features/youtube/YouTubeCollectionView'
import {
	YouTubeLibraryView,
	type YouTubeLibraryViewProps,
} from '@/features/youtube/YouTubeLibraryView'

export interface YouTubeMusicContentProps extends Omit<
	YouTubeLibraryViewProps,
	'mode'
> {
	mode: NonNullable<YouTubeLibraryViewProps['mode']> | 'collection'
	collection?: YouTubeCollectionItem
}

/** Compatibility entry point, including following.tsx's mode='artists'. */
export function YouTubeMusicContent({
	mode,
	collection,
	...props
}: YouTubeMusicContentProps) {
	if (collection)
		return (
			<YouTubeCollectionView
				key={`${collection.browseId}:${collection.params ?? ''}`}
				collection={collection}
			/>
		)

	if (mode === 'collection') return null

	return (
		<YouTubeLibraryView
			mode={mode}
			{...props}
		/>
	)
}
