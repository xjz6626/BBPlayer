import type { QueryClient } from '@tanstack/react-query'

import { youtubeCloudKey } from './keys'

/** Cancel old identity requests before dropping their cached private responses. */
export async function clearYouTubeCloudQueries(
	client: QueryClient,
): Promise<void> {
	await client.cancelQueries({ queryKey: youtubeCloudKey })
	client.removeQueries({ queryKey: youtubeCloudKey })
}
