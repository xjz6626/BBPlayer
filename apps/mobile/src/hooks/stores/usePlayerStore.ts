import {
	Orpheus,
	PlaybackState,
	type Track as OrpheusTrack,
} from '@bbplayer/orpheus'
import { create } from 'zustand'

import { trackService } from '@/lib/services/trackService'
import type { Track } from '@/types/core/media'
import log from '@/utils/log'

const logger = log.extend('Store.Player')
let syncRevision = 0
let initialized = false

const createFallbackTrack = (track: OrpheusTrack): Track | null => {
	const videoId = /^youtube::([A-Za-z0-9_-]{11})$/.exec(track.id)?.[1]
	const source: Track['source'] = videoId ? 'youtube' : 'bilibili'
	const now = new Date()

	const baseTrack = {
		id: -1,
		uniqueKey: track.id,
		title: track.title ?? '未知曲目',
		artist: track.artist
			? {
					id: -1,
					name: track.artist,
					source,
					createdAt: now,
					updatedAt: now,
				}
			: null,
		coverUrl: track.artwork ?? null,
		duration: track.duration ?? 0,
		createdAt: now,
		updatedAt: now,
	}

	if (videoId) {
		return {
			...baseTrack,
			source: 'youtube',
			youtubeMetadata: { videoId },
		}
	}

	try {
		const url = new URL(track.url)

		if (url.protocol !== 'orpheus:' || url.hostname !== 'bilibili') return null
		const bvid = url.searchParams.get('bvid')

		if (!bvid) return null
		const cidParam = url.searchParams.get('cid')
		const parsedCid = cidParam ? Number(cidParam) : null
		const cid = Number.isFinite(parsedCid) ? parsedCid : null

		return {
			...baseTrack,
			source: 'bilibili',
			bilibiliMetadata: {
				bvid,
				cid,
				isMultiPage: cid !== null,
				videoIsValid: true,
			},
		}
	} catch {
		return null
	}
}

interface PlayerState {
	orpheusTrack: OrpheusTrack | null
	internalTrack: Track | null
	currentIndex: number
	/**
	 * 最近一次收到的播放状态。原生层没有读取它的接口，只能从启动起一直订阅；
	 * usePlaybackState 在组件挂载后才开始收，会错过挂载前的状态，比如已经播完
	 */
	playbackState: PlaybackState

	initialize: () => void
	sync: () => Promise<void>
}

export const usePlayerStore = create<PlayerState>((set, get) => ({
	orpheusTrack: null,
	internalTrack: null,
	currentIndex: -1,
	playbackState: PlaybackState.IDLE,

	initialize: () => {
		if (initialized) return
		initialized = true
		void get().sync()

		Orpheus.addListener('onTrackStarted', async () => {
			await get().sync()
		})
		Orpheus.addListener('onQueueChanged', async () => {
			await get().sync()
		})
		Orpheus.addListener('onPlaybackStateChanged', ({ state }) => {
			set({ playbackState: state })
		})
	},

	sync: async () => {
		const revision = ++syncRevision

		try {
			const [currentTrack, currentIndex] = await Promise.all([
				Orpheus.getCurrentTrack(),
				Orpheus.getCurrentIndex(),
			])

			if (revision !== syncRevision) return
			const internalTrack = get().internalTrack
			const currentInternalTrackId = internalTrack?.uniqueKey
			const newTrackId = currentTrack?.id

			set({
				orpheusTrack: currentTrack,
				currentIndex,
				internalTrack:
					newTrackId === currentInternalTrackId ? internalTrack : null,
			})

			if (!currentTrack) {
				return
			}

			if (newTrackId !== currentInternalTrackId) {
				const result = await trackService.getTrackByUniqueKey(currentTrack.id)

				if (revision !== syncRevision || get().orpheusTrack?.id !== newTrackId)
					return

				if (result.isErr()) {
					const fallbackTrack = createFallbackTrack(currentTrack)

					if (fallbackTrack) {
						set({ internalTrack: fallbackTrack })
						logger.warning('player.track.queue_fallback', {
							'track.id': currentTrack.id,
							'error.message': result.error.message,
						})

						return
					}

					logger.warning('player.track.lookup_failed', {
						'track.id': currentTrack.id,
						'error.message': result.error.message,
					})

					return
				}

				set({ internalTrack: result.value })
			}
		} catch (e) {
			logger.warning('player.state.sync_failed', {}, e)
		}
	},
}))

export default usePlayerStore
