import type { RadioQueueLength } from '@bbplayer/vv-core'
import { Play, Radio } from 'lucide-react'
import { useId } from 'react'

import { QueueLengthPicker, Spinner } from '@/components/Controls'
import { useRadioQueueLength } from '@/hooks/useDesktopData'

interface RoamingCardProps {
	queueLength: RadioQueueLength
	busy: boolean
	onStart: () => void
	expanded?: boolean
}

export function RoamingCard({
	queueLength,
	busy,
	onStart,
	expanded = false,
}: RoamingCardProps) {
	const { mutate, isPending } = useRadioQueueLength()
	const titleId = useId()

	return (
		<section
			className='roaming-card glass'
			aria-labelledby={titleId}
		>
			<div className='roaming-content'>
				<div className='roaming-heading'>
					<Radio aria-hidden='true' />
					<h2 id={titleId}>{expanded ? '漫游设置' : 'VV 漫游'}</h2>
				</div>
				{!expanded && <p>从你的播放记录和收藏中发现相似歌曲。</p>}
				<div className='roaming-controls'>
					<div className='length-control'>
						<span>队列长度</span>
						<QueueLengthPicker
							value={queueLength}
							onChange={mutate}
							disabled={isPending || busy}
						/>
					</div>
					<button
						type='button'
						className='button primary'
						disabled={busy || isPending}
						onClick={onStart}
					>
						{busy ? <Spinner /> : <Play />}
						{busy ? '正在生成队列' : expanded ? '立即开启 VV 漫游' : '开启漫游'}
					</button>
				</div>
			</div>
			<div
				className='roaming-art'
				aria-hidden='true'
			>
				<div className='orbit orbit-outer' />
				<div className='orbit orbit-middle' />
				<div className='orbit orbit-inner' />
				<div className='orbit-center' />
			</div>
		</section>
	)
}
