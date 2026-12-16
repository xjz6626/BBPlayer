import type { DesktopSettings } from '@shared/ipc'
import {
	Clock3,
	History,
	LibraryBig,
	ListMusic,
	TvMinimalPlay,
} from 'lucide-react'
import { useEffect, useState } from 'react'

import { TrackFilters } from '@/components/Controls'
import { RoamingCard } from '@/components/RoamingCard'
import { TrackList, type SimilarRadioAction } from '@/components/TrackRow'
import type { useRadioActions } from '@/hooks/useTrackActions'
import { usePlayerStore } from '@/stores/usePlayerStore'

const SEED_POOL = [
	{ icon: History, title: '播放记录', detail: '最近播放的 80 首歌曲' },
	{ icon: LibraryBig, title: 'Bilibili', detail: '登录后纳入所有收藏夹' },
	{ icon: TvMinimalPlay, title: 'YouTube Music', detail: '登录后纳入音乐库' },
	{ icon: Clock3, title: '时间衰减', detail: '近期用过的种子降低权重' },
]

interface RoamingPageProps {
	settings: DesktopSettings
	radio: ReturnType<typeof useRadioActions>
	similar: SimilarRadioAction
}

export function RoamingPage({ settings, radio, similar }: RoamingPageProps) {
	const [scene, setScene] = useState(settings.defaultScene)
	const [source, setSource] = useState(settings.defaultSource)

	useEffect(() => setScene(settings.defaultScene), [settings.defaultScene])
	useEffect(() => setSource(settings.defaultSource), [settings.defaultSource])
	const queue = usePlayerStore((state) => state.queue)
	const queueKind = usePlayerStore((state) => state.queueKind)
	const tracks = queueKind === 'roaming' ? queue : []

	return (
		<div className='page-content'>
			<header className='page-header'>
				<div className='page-title'>
					<span className='page-eyebrow'>Dual-source Radio</span>
					<h1>VV 漫游</h1>
				</div>
			</header>
			<TrackFilters
				scene={scene}
				source={source}
				onSceneChange={setScene}
				onSourceChange={setSource}
			/>
			<RoamingCard
				queueLength={settings.radioQueueLength}
				busy={radio.isStartingRadio}
				onStart={() =>
					radio.roaming.mutate({
						scene,
						source,
						queueLength: settings.radioQueueLength,
					})
				}
				expanded
			/>
			<section
				className='content-section'
				aria-labelledby='seed-heading'
			>
				<div className='section-heading'>
					<h2 id='seed-heading'>双源种子池</h2>
				</div>
				<ul className='seed-pool'>
					{SEED_POOL.map(({ title, detail, icon: Icon }) => (
						<li
							className='glass'
							key={title}
						>
							<Icon aria-hidden='true' />
							<strong>{title}</strong>
							<span>{detail}</span>
						</li>
					))}
				</ul>
			</section>
			<section
				className='content-section glass track-panel'
				aria-labelledby='roaming-preview'
			>
				<div className='section-heading'>
					<h2 id='roaming-preview'>
						<ListMusic /> 当前漫游队列{' '}
						<span className='count'>{tracks.length}</span>
					</h2>
				</div>
				{tracks.length > 0 ? (
					<TrackList
						tracks={tracks}
						similar={similar}
					/>
				) : (
					<div className='feed-status'>开启漫游后，歌曲会在这里显示</div>
				)}
			</section>
		</div>
	)
}
