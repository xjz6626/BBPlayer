import type { OverlayState } from '@shared/ipc'
import { useEffect, useState } from 'react'

import { playerStore } from '@/stores/usePlayerStore'
import { errorMessage } from '@/utils/format'

export function reportOverlayError(error: Error) {
	playerStore.getState().pushToast('桌面歌词 · ' + errorMessage(error), 'error')
}

export function useOverlayConfig() {
	const [config, setConfig] = useState<OverlayState | null>(null)

	useEffect(() => {
		let current = true
		let receivedUpdate = false

		const unsubscribe = window.vvplayer.overlay.onConfigUpdate((state) => {
			receivedUpdate = true
			setConfig(state)
		})

		void window.vvplayer.overlay
			.getState()
			.then((state) => {
				if (current && !receivedUpdate) setConfig(state)
			})
			.catch(reportOverlayError)

		return () => {
			current = false
			unsubscribe()
		}
	}, [])

	return config
}
