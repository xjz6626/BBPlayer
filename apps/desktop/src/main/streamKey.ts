import type { UnifiedTrack, VVSource } from '@bbplayer/vv-core'

export interface StreamKey {
	source: VVSource
	id: string
	cid?: number
}

export function parseStreamKey(params: URLSearchParams): StreamKey | null {
	const source = params.get('source')
	const id = params.get('id') ?? ''
	const value = params.get('cid')
	const cid = value === null ? undefined : Number(value)

	if (
		source === 'youtube' &&
		/^[A-Za-z0-9_-]{11}$/.test(id) &&
		cid === undefined
	)
		return { source, id }

	if (
		source === 'bilibili' &&
		/^BV[A-Za-z0-9]{10}$/.test(id) &&
		(cid === undefined || (Number.isSafeInteger(cid) && cid > 0))
	)
		return { source, id, cid }

	return null
}

export function trackStreamKey(track: UnifiedTrack): StreamKey {
	const params = new URLSearchParams({ source: track.source })
	const metadata = track.bilibiliTrack?.bilibiliMetadata

	params.set(
		'id',
		track.source === 'bilibili'
			? (metadata?.bvid ?? '')
			: (track.youtubeSong?.videoId ?? ''),
	)

	if (track.source === 'bilibili' && metadata?.cid)
		params.set('cid', String(metadata.cid))

	const key = parseStreamKey(params)

	if (!key) throw new Error('Track has no valid provider ID')

	return key
}

export function streamIdentity({ source, id, cid }: StreamKey) {
	return `${source}:${id}:${cid ?? ''}`
}
