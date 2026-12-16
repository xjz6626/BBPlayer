import '@/styles/lyrics-overlay.css'

import type { OverlayPlaybackState } from '@shared/ipc'
import { GripHorizontal, Languages, Lock, Minus, Plus, X } from 'lucide-react'
import { useEffect, useState } from 'react'

import { IconButton } from '@/components/Controls'
import { LyricWords } from '@/components/LyricWords'
import { reportOverlayError, useOverlayConfig } from '@/hooks/useLyricsOverlay'

export function LyricsOverlayPage() {
	const config = useOverlayConfig()
	const [playback, setPlayback] = useState<OverlayPlaybackState | null>(null)
	const overlay = window.vvplayer.overlay

	useEffect(() => {
		let current = true
		let receivedUpdate = false

		const unsubscribe = overlay.onPlaybackUpdate((state) => {
			receivedUpdate = true
			setPlayback(state)
		})

		void overlay
			.getPlayback()
			.then((state) => {
				if (current && !receivedUpdate) setPlayback(state)
			})
			.catch(reportOverlayError)

		return () => {
			current = false
			unsubscribe()
		}
	}, [overlay])

	const track = playback?.track
	const line = playback?.activeLine
	const translation = config?.showTranslation ? line?.translation : undefined

	const secondary =
		translation ||
		playback?.nextLine?.content ||
		(!line ? track?.artistName : undefined)

	return (
		<main
			className='floating-lyrics'
			style={{ fontSize: config?.fontSize }}
			aria-label='桌面歌词'
		>
			<div
				className='floating-lyrics-card'
				style={{ opacity: config?.opacity }}
			>
				<p className='floating-lyrics-current'>
					{line && playback ? (
						<LyricWords
							line={line}
							timeMs={playback.lyricTimeMs}
						/>
					) : (
						track?.title || '暂无播放'
					)}
				</p>
				{secondary && <p className='floating-lyrics-secondary'>{secondary}</p>}
			</div>
			{config && !config.locked && (
				<div
					className='floating-lyrics-toolbar'
					role='group'
					aria-label='桌面歌词工具栏'
				>
					<span
						className='floating-lyrics-drag'
						title='拖动桌面歌词'
					>
						<GripHorizontal />
					</span>
					<IconButton
						label='锁定桌面歌词'
						title='锁定后可从播放器解锁'
						onClick={() =>
							void overlay.setLocked(true).catch(reportOverlayError)
						}
					>
						<Lock />
					</IconButton>
					<IconButton
						label='缩小字号'
						disabled={config.fontSize <= 12}
						onClick={() =>
							void overlay
								.updateConfig({ fontSize: Math.max(12, config.fontSize - 2) })
								.catch(reportOverlayError)
						}
					>
						<Minus />
					</IconButton>
					<IconButton
						label='放大字号'
						disabled={config.fontSize >= 96}
						onClick={() =>
							void overlay
								.updateConfig({ fontSize: Math.min(96, config.fontSize + 2) })
								.catch(reportOverlayError)
						}
					>
						<Plus />
					</IconButton>
					<IconButton
						label='显示译文'
						aria-pressed={config.showTranslation}
						onClick={() =>
							void overlay
								.updateConfig({ showTranslation: !config.showTranslation })
								.catch(reportOverlayError)
						}
					>
						<Languages />
					</IconButton>
					<IconButton
						label='关闭桌面歌词'
						onClick={() =>
							void overlay.setVisible(false).catch(reportOverlayError)
						}
					>
						<X />
					</IconButton>
				</div>
			)}
		</main>
	)
}
