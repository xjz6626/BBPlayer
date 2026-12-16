import type { OverlayState } from '@shared/ipc'
import { Captions, Lock, LockOpen } from 'lucide-react'

import { IconButton } from '@/components/Controls'
import { reportOverlayError } from '@/hooks/useLyricsOverlay'

export function OverlayToggle({ config }: { config: OverlayState | null }) {
	return (
		<IconButton
			label={config?.visible ? '隐藏桌面歌词' : '显示桌面歌词'}
			aria-pressed={config?.visible ?? false}
			className={config?.visible ? 'accent-button' : ''}
			disabled={!config}
			onClick={() =>
				void window.vvplayer.overlay.toggle().catch(reportOverlayError)
			}
		>
			<Captions />
		</IconButton>
	)
}

export function OverlayLock({ config }: { config: OverlayState }) {
	return (
		<IconButton
			label={config.locked ? '解锁桌面歌词' : '锁定桌面歌词'}
			aria-pressed={config.locked}
			onClick={() =>
				void window.vvplayer.overlay
					.setLocked(!config.locked)
					.catch(reportOverlayError)
			}
		>
			{config.locked ? <Lock /> : <LockOpen />}
		</IconButton>
	)
}

export function OverlayControls({ config }: { config: OverlayState | null }) {
	if (!config) return null

	const overlay = window.vvplayer.overlay

	return (
		<div
			className='stage-toolbar overlay-controls'
			role='group'
			aria-label='桌面歌词设置'
		>
			<OverlayToggle config={config} />
			<OverlayLock config={config} />
			<label>
				字号 {config.fontSize}px
				<input
					type='range'
					min={12}
					max={96}
					value={config.fontSize}
					onChange={(event) =>
						void overlay
							.updateConfig({ fontSize: event.currentTarget.valueAsNumber })
							.catch(reportOverlayError)
					}
				/>
			</label>
			<label>
				不透明度
				<input
					type='range'
					min={0.1}
					max={1}
					step={0.05}
					value={config.opacity}
					onChange={(event) =>
						void overlay
							.updateConfig({
								opacity: event.currentTarget.valueAsNumber,
							})
							.catch(reportOverlayError)
					}
				/>
			</label>
			<label>
				<input
					type='checkbox'
					checked={config.showTranslation}
					onChange={(event) =>
						void overlay
							.updateConfig({
								showTranslation: event.currentTarget.checked,
							})
							.catch(reportOverlayError)
					}
				/>
				桌面译文
			</label>
		</div>
	)
}
