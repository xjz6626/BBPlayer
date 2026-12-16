import type { LyricLine } from '@bbplayer/splash'
import type { CSSProperties } from 'react'

interface LyricWordsProps {
	line: LyricLine
	timeMs: number
}

export function LyricWords({ line, timeMs }: LyricWordsProps) {
	if (!line.isDynamic || !line.spans.length) return line.content

	return line.spans.map((span) => {
		const progress = Math.min(
			1,
			Math.max(0, (timeMs - span.startTime) / Math.max(1, span.duration)),
		)

		const style: CSSProperties & { '--word-progress': string } = {
			'--word-progress': progress * 100 + '%',
		}

		return (
			<span
				className='lyric-word'
				key={span.startTime + ':' + span.endTime + ':' + span.text}
				style={style}
			>
				{span.text}
			</span>
		)
	})
}
