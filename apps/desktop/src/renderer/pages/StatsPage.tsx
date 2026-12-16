import type { UnifiedTrack } from '@bbplayer/vv-core'
import type { PlayStatsSummary } from '@shared/ipc'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Play, Trash2 } from 'lucide-react'
import { useDeferredValue, useState } from 'react'

import { ConfirmAction } from '@/components/ConfirmAction'
import { FeedStatus, IconButton } from '@/components/Controls'
import { SourceBadge } from '@/components/TrackRow'
import { resumePositionsQuery, statsKey } from '@/hooks/useListeningData'
import { playerStore } from '@/stores/usePlayerStore'
import {
	formatDuration,
	formatListeningDuration,
	SCENE_LABELS,
} from '@/utils/format'

const HEATMAP_DAYS = 365
const HISTORY_PAGE_SIZE = 50
const CELL_SIZE = 14
const SCENES = ['vocaloid_cn', 'vocaloid_jp', 'anime', 'other'] as const
const NUMBER = new Intl.NumberFormat('zh-CN')

const DATE_TIME = new Intl.DateTimeFormat('zh-CN', {
	dateStyle: 'medium',
	timeStyle: 'short',
})

async function getStats() {
	// The IPC horizon applies to totals and heatmap together. Keep all totals and the last 365 cells.
	const summary = await window.vvplayer.stats.getSummary(36_600)

	return { ...summary, heatmap: summary.heatmap.slice(-HEATMAP_DAYS) }
}

function ListeningHeatmap({ days }: { days: PlayStatsSummary['heatmap'] }) {
	const firstDay = days[0]?.date

	const offset = firstDay
		? (new Date(firstDay + 'T00:00:00').getDay() + 6) % 7
		: 0

	const peak = Math.max(1, ...days.map(({ durationSec }) => durationSec))

	return (
		<section className='stage-card glass'>
			<h2>365 天听歌热力图</h2>
			<svg
				className='listening-heatmap'
				role='img'
				aria-label='过去 365 天每日听歌时长热力图'
				viewBox={`0 0 ${53 * CELL_SIZE} ${7 * CELL_SIZE}`}
			>
				{days.map(({ date, count, durationSec }, index) => {
					const cell = index + offset

					const level = count
						? Math.max(1, Math.ceil(4 * Math.sqrt(durationSec / peak)))
						: 0

					return (
						<rect
							key={date}
							x={Math.floor(cell / 7) * CELL_SIZE}
							y={(cell % 7) * CELL_SIZE}
							width={11}
							height={11}
							rx={2}
							data-level={level}
						>
							<title>{`${date} · ${count} 次 · ${formatListeningDuration(durationSec)}`}</title>
						</rect>
					)
				})}
			</svg>
			<div className='heatmap-footer'>
				<span>
					{firstDay} — {days.at(-1)?.date}
				</span>
				<span className='heatmap-legend'>
					少
					{[0, 1, 2, 3, 4].map((level) => (
						<i
							key={level}
							data-level={level}
						/>
					))}
					多
				</span>
			</div>
		</section>
	)
}

function StatsOverview({ summary }: { summary: PlayStatsSummary }) {
	const { totalPlays, totalDurationSec, sourceBreakdown, sceneBreakdown } =
		summary

	const biliPercent = totalPlays
		? Math.round((100 * sourceBreakdown.bilibili.count) / totalPlays)
		: 0

	const ytPercent = totalPlays ? 100 - biliPercent : 0

	return (
		<div className='stats-cards'>
			<section className='stage-card glass'>
				<h2>累计播放次数</h2>
				<strong className='stat-value'>{NUMBER.format(totalPlays)}</strong>
			</section>
			<section className='stage-card glass'>
				<h2>累计听歌时长</h2>
				<strong className='stat-value'>
					{formatListeningDuration(totalDurationSec)}
				</strong>
			</section>
			<section className='stage-card glass'>
				<h2>双源占比</h2>
				<div
					className='source-ratio'
					aria-hidden='true'
				>
					<span style={{ width: biliPercent + '%' }} />
					<span style={{ width: ytPercent + '%' }} />
				</div>
				<div className='stats-breakdown'>
					<span>B 站 {biliPercent}%</span>
					<span>YT Music {ytPercent}%</span>
				</div>
			</section>
			<section className='stage-card glass'>
				<h2>场景分布</h2>
				<div className='stats-breakdown'>
					{SCENES.map((scene) => (
						<span key={scene}>
							{SCENE_LABELS[scene]}{' '}
							<strong>{NUMBER.format(sceneBreakdown[scene].count)}</strong>
						</span>
					))}
				</div>
			</section>
		</div>
	)
}

interface PlayTrackButtonProps {
	track: UnifiedTrack
	onClick?: () => void
}

function PlayTrackButton({ track, onClick }: PlayTrackButtonProps) {
	return (
		<button
			type='button'
			className='track-title'
			title={track.title}
			onClick={onClick ?? (() => playerStore.getState().playTrack(track))}
		>
			<strong>{track.title}</strong>
			<span>{track.artistName}</span>
		</button>
	)
}

function TopLists({ summary }: { summary: PlayStatsSummary }) {
	return (
		<div className='stats-ranked'>
			<section className='stage-card glass'>
				<h2>Top 10 常听曲目</h2>
				{!summary.topTracks.length && (
					<p className='stage-muted'>暂无播放统计</p>
				)}
				<ol className='stage-list'>
					{summary.topTracks.map(({ track, count, durationSec }) => (
						<li key={track.uniqueKey}>
							<PlayTrackButton track={track} />
							<span>
								{NUMBER.format(count)} 次 ·{' '}
								{formatListeningDuration(durationSec)}
							</span>
						</li>
					))}
				</ol>
			</section>
			<section className='stage-card glass'>
				<h2>Top 10 常听歌手 / UP 主</h2>
				{!summary.topArtists.length && (
					<p className='stage-muted'>暂无播放统计</p>
				)}
				<ol className='stage-list'>
					{summary.topArtists.map(({ artistName, count, durationSec }) => (
						<li key={artistName}>
							<strong>{artistName}</strong>
							<span>
								{NUMBER.format(count)} 次 ·{' '}
								{formatListeningDuration(durationSec)}
							</span>
						</li>
					))}
				</ol>
			</section>
		</div>
	)
}

function ResumeList({ seek }: { seek: (time: number) => void }) {
	const queryClient = useQueryClient()
	const positions = useQuery(resumePositionsQuery)

	const clear = useMutation({
		mutationFn: (key: string) =>
			window.vvplayer.podcast.clearResumePosition(key),
		onSuccess: () =>
			queryClient.invalidateQueries({
				queryKey: resumePositionsQuery.queryKey,
			}),
	})

	if (!positions.data?.length && !positions.error) return null

	return (
		<details className='stage-card glass resume-list'>
			<summary>断点续播 {positions.data?.length ?? ''}</summary>
			<FeedStatus
				busy={positions.isPending}
				error={positions.error}
				onRetry={() => void positions.refetch()}
				empty={false}
				emptyMessage=''
			/>
			{clear.error && (
				<p
					className='playback-error'
					role='alert'
				>
					{clear.error.message}
				</p>
			)}
			<ul className='stage-list'>
				{positions.data?.map(
					({ uniqueKey, track, positionSec, durationSec }) => (
						<li key={uniqueKey}>
							<PlayTrackButton
								track={track}
								onClick={() => {
									playerStore.getState().playTrack(track)
									seek(positionSec)
								}}
							/>
							<span>
								{formatDuration(positionSec)} / {formatDuration(durationSec)}
							</span>
							<IconButton
								label={'清除进度 · ' + track.title}
								disabled={clear.isPending}
								onClick={() => clear.mutate(uniqueKey)}
							>
								<Trash2 />
							</IconButton>
						</li>
					),
				)}
			</ul>
		</details>
	)
}

function PlayHistory() {
	const queryClient = useQueryClient()
	const [input, setInput] = useState('')
	const [limit, setLimit] = useState(HISTORY_PAGE_SIZE)
	const [confirm, setConfirm] = useState(false)
	const keyword = useDeferredValue(input.trim())

	const history = useQuery({
		queryKey: [...statsKey, 'history', keyword, limit],
		queryFn: () =>
			window.vvplayer.stats.getHistory({ keyword, limit: limit + 1 }),
	})

	const clear = useMutation({
		mutationFn: () => window.vvplayer.stats.clearHistory(),
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: statsKey })
			setConfirm(false)
		},
	})

	return (
		<section className='stage-card glass'>
			<div className='section-heading'>
				<h2>听歌历史</h2>
				<button
					type='button'
					className='button danger'
					onClick={() => {
						clear.reset()
						setConfirm(true)
					}}
				>
					<Trash2 /> 清空历史
				</button>
			</div>
			<input
				className='stage-input'
				type='search'
				aria-label='搜索听歌历史'
				placeholder='搜索曲目或歌手 / UP 主'
				value={input}
				onChange={(event) => {
					setInput(event.currentTarget.value)
					setLimit(HISTORY_PAGE_SIZE)
				}}
			/>
			<FeedStatus
				busy={history.isPending}
				error={history.error}
				onRetry={() => void history.refetch()}
				empty={!history.data?.length}
				emptyMessage={keyword ? '没有匹配的播放记录' : '暂无听歌历史'}
			/>
			<ul className='stage-list history-list'>
				{history.data
					?.slice(0, limit)
					.map(({ id, track, playedAt, listenedSec }) => (
						<li key={id}>
							<Play aria-hidden='true' />
							<PlayTrackButton track={track} />
							<SourceBadge source={track.source} />
							<span>
								{DATE_TIME.format(playedAt)} ·{' '}
								{formatListeningDuration(listenedSec)}
							</span>
						</li>
					))}
			</ul>
			{(history.data?.length ?? 0) > limit && (
				<button
					type='button'
					className='button'
					onClick={() => setLimit(limit + HISTORY_PAGE_SIZE)}
				>
					加载更多
				</button>
			)}
			{confirm && (
				<ConfirmAction
					title='清空听歌历史'
					pending={clear.isPending}
					error={clear.error}
					onConfirm={() => clear.mutate()}
					onClose={() => setConfirm(false)}
				>
					清空全部听歌历史与相关播放统计？
				</ConfirmAction>
			)}
		</section>
	)
}

export function StatsPage({ seek }: { seek: (time: number) => void }) {
	const summary = useQuery({
		queryKey: [...statsKey, 'summary'],
		queryFn: getStats,
	})

	return (
		<div className='page-content stage-three-page'>
			<header className='page-header'>
				<div className='page-title'>
					<span className='page-eyebrow'>Listening Insights</span>
					<h1>统计与历史</h1>
				</div>
			</header>
			<FeedStatus
				busy={summary.isPending}
				error={summary.error}
				onRetry={() => void summary.refetch()}
				empty={false}
				emptyMessage=''
			/>
			{summary.data && (
				<>
					<StatsOverview summary={summary.data} />
					<ListeningHeatmap days={summary.data.heatmap} />
				</>
			)}
			<ResumeList seek={seek} />
			{summary.data && <TopLists summary={summary.data} />}
			<PlayHistory />
		</div>
	)
}
