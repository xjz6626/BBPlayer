import { Orpheus } from '@bbplayer/orpheus'

/**
 * 尝试获取本地已下载的封面 URI，如果不存在则返回原始 coverUrl。
 */
export function resolveTrackCover(
	uniqueKey: string | undefined,
	remoteCoverUrl: string | null | undefined,
): string | null | undefined {
	if (!uniqueKey) return remoteCoverUrl

	return Orpheus.getDownloadedCoverUri(uniqueKey) ?? remoteCoverUrl
}
