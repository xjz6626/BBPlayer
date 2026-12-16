import type { UnifiedTrack, VVScene, VVSourceFilter } from '@bbplayer/vv-core'

export const SCENE_LABELS: Record<VVScene | 'other', string> = {
	all: '全部',
	vocaloid_cn: '中V',
	vocaloid_jp: '日V',
	anime: '动漫',
	other: '其他',
}

export const SOURCE_LABELS: Record<VVSourceFilter, string> = {
	all: '全部来源',
	bilibili: 'B站',
	youtube: 'YTM',
}

export function formatDuration(seconds: number) {
	const total = Number.isFinite(seconds) ? Math.max(0, Math.floor(seconds)) : 0

	return [Math.floor(total / 60), total % 60]
		.map((value) => String(value).padStart(2, '0'))
		.join(':')
}

export function errorMessage(error: Error | string) {
	return error instanceof Error ? error.message : error
}

export function getImageProxyUrl(url: string | null | undefined) {
	if (!url) return Promise.resolve(null)

	const normalized = URL.parse(url.startsWith('//') ? 'https:' + url : url)

	if (
		!normalized ||
		!['http:', 'https:'].includes(normalized.protocol) ||
		normalized.username ||
		normalized.password
	)
		return Promise.resolve(null)

	return window.vvplayer.player.getImageProxyUrl(normalized.href)
}

export function distinctTracks(tracks: UnifiedTrack[]) {
	const seen = new Set<string>()

	return tracks.filter(({ uniqueKey }) => {
		if (seen.has(uniqueKey)) return false
		seen.add(uniqueKey)

		return true
	})
}

export function formatListeningDuration(seconds: number) {
	const total = Math.floor(seconds)
	const hours = Math.floor(total / 3600)
	const minutes = Math.floor((total % 3600) / 60)
	const remainder = total % 60

	if (hours) return `${hours} 小时 ${minutes} 分钟`

	if (minutes) return `${minutes} 分钟 ${remainder} 秒`

	return total > 0 || seconds === 0 ? `${remainder} 秒` : '< 1 秒'
}

export function formatBytes(bytes: number) {
	const units = ['B', 'KiB', 'MiB', 'GiB', 'TiB']

	const unit = bytes
		? Math.min(Math.floor(Math.log2(bytes) / 10), units.length - 1)
		: 0

	return `${(bytes / 1024 ** unit).toLocaleString(undefined, { maximumFractionDigits: 1 })} ${units[unit]}`
}
