import { useRef, useState } from 'react'

import { startTrackRadio } from '@/features/vv/radio'
import type { Track } from '@/types/core/media'
import { toastAndLogError } from '@/utils/error-handling'
import toast from '@/utils/toast'

export function usePlayerRadio(track: Track | null | undefined) {
	const busy = useRef(false)
	const [isStarting, setIsStarting] = useState(false)

	const startRadio = async () => {
		if (!track || busy.current) return
		busy.current = true
		setIsStarting(true)

		try {
			await startTrackRadio(track)
			toast.success('已开启相似漫游 Radio')
		} catch (error) {
			toastAndLogError('开启相似漫游失败', error, 'Player.Radio')
		} finally {
			busy.current = false
			setIsStarting(false)
		}
	}

	return { startRadio, isStarting }
}
