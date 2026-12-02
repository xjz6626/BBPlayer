import { startTrackRadio, startVVMixRadio } from '@/features/vv/radio'
import { playUnifiedTracks } from '@/features/vv/trackPersistence'
import type { UnifiedMusicTrack, VVScene } from '@/features/vv/types'
import { useTracedMutation } from '@/hooks/utils/useTracedQuery'
import { toastAndLogError } from '@/utils/error-handling'

export function useVVPlayback() {
	return useTracedMutation({
		span: { name: 'vv.feed.playback' },
		mutationFn: async (action: {
			kind: 'all' | 'mix' | 'theme'
			tracks: readonly UnifiedMusicTrack[]
			scene: VVScene
		}) => {
			if (action.kind === 'all') await playUnifiedTracks(action.tracks)
			else if (action.kind === 'theme') {
				if (!action.tracks.length) throw new Error('还没有可用的主题种子曲目')
				await startTrackRadio(action.tracks[0], { playNow: true })
			} else await startVVMixRadio(action.scene, action.tracks)
		},
		onError: (error) => toastAndLogError('播放失败', error, 'VV.Playback'),
	})
}
