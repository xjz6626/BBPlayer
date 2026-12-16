import {
	getWeeklyMainEntries,
	VV_DISCOVER_TAGS,
	type WeeklyVocalRankResult,
} from '@bbplayer/vv-core'
import type { DesktopSettings, DiscoverHomeRequest } from '@shared/ipc'
import {
	useInfiniteQuery,
	useMutation,
	useQuery,
	useQueryClient,
} from '@tanstack/react-query'
import {
	ArrowLeft,
	ChartNoAxesColumnIncreasing,
	Music2,
	Play,
	RefreshCw,
	SlidersHorizontal,
	Tags,
} from 'lucide-react'
import { useEffect, useState, type CSSProperties } from 'react'

import {
	FeedStatus,
	IconButton,
	Spinner,
	TrackFilters,
} from '@/components/Controls'
import { RoamingCard } from '@/components/RoamingCard'
import {
	TrackList,
	TrackRow,
	type SimilarRadioAction,
} from '@/components/TrackRow'
import type { useRadioActions } from '@/hooks/useTrackActions'
import { playerStore } from '@/stores/usePlayerStore'
import { distinctTracks, errorMessage } from '@/utils/format'

const homeKey = (
	scene: DesktopSettings['defaultScene'],
	source: DesktopSettings['defaultSource'],
) => ['catalog', 'home', scene, source] as const

const weeklyKey = ['catalog', 'weekly'] as const

interface DiscoverPageProps {
	settings: DesktopSettings
	radio: ReturnType<typeof useRadioActions>
	similar: SimilarRadioAction
}

export function DiscoverPage({ settings, radio, similar }: DiscoverPageProps) {
	const [scene, setScene] = useState(settings.defaultScene)
	const [source, setSource] = useState(settings.defaultSource)

	useEffect(() => setScene(settings.defaultScene), [settings.defaultScene])
	useEffect(() => setSource(settings.defaultSource), [settings.defaultSource])
	const [themeId, setThemeId] = useState<string>()
	const queryClient = useQueryClient()

	const home = useQuery({
		queryKey: homeKey(scene, source),
		queryFn: () => window.vvplayer.discover.getHome({ scene, source }),
	})

	const weekly = useQuery({
		queryKey: weeklyKey,
		queryFn: () => window.vvplayer.discover.getWeeklyRank(),
		enabled:
			source === 'youtube' || (!home.isPending && !home.data?.weeklyRank),
	})

	const refreshHome = useMutation({
		mutationFn: (request: DiscoverHomeRequest) =>
			window.vvplayer.discover.getHome({ ...request, refresh: true }),
		onSuccess: (result, request) => {
			queryClient.setQueryData(homeKey(request.scene, request.source), result)

			if (result.weeklyRank)
				queryClient.setQueryData(weeklyKey, result.weeklyRank)
		},
		onError: (error) =>
			playerStore
				.getState()
				.pushToast('刷新失败 · ' + errorMessage(error), 'error'),
	})

	const refreshRank = useMutation({
		mutationFn: () => window.vvplayer.discover.getWeeklyRank(true),
		onSuccess: (result) => queryClient.setQueryData(weeklyKey, result),
		onError: (error) =>
			playerStore
				.getState()
				.pushToast('榜单刷新失败 · ' + errorMessage(error), 'error'),
	})

	const theme = useInfiniteQuery({
		queryKey: ['catalog', 'theme', themeId, source],
		queryFn: ({ pageParam }) => {
			if (!themeId) throw new Error('未选择推荐主题')

			return window.vvplayer.discover.getThemeFeed({
				themeId,
				source,
				page: pageParam,
			})
		},
		initialPageParam: 1,
		getNextPageParam: (last, _pages, page) =>
			page < 100 && (last.nextBilibiliPage || last.youtubeContinuation)
				? page + 1
				: undefined,
		enabled: Boolean(themeId),
	})

	const themeName = VV_DISCOVER_TAGS.find(({ id }) => id === themeId)?.name

	const tracks = themeId
		? distinctTracks(theme.data?.pages.flatMap((result) => result.tracks) ?? [])
		: (home.data?.tracks ?? [])

	const feed = themeId ? theme : home

	function changeScene(value: typeof scene) {
		setScene(value)
		setThemeId(undefined)
	}

	function refreshFeed() {
		if (themeId)
			void queryClient.resetQueries({
				queryKey: ['catalog', 'theme', themeId, source],
				exact: true,
			})
		else refreshHome.mutate({ scene, source })
	}

	return (
		<div className='page-content discover-page'>
			<header className='page-header'>
				<div className='page-title'>
					<span className='page-eyebrow'>Vocaloid · Anime · 双源</span>
					<h1>首页发现</h1>
				</div>
				<button
					type='button'
					className='button'
					disabled={feed.isFetching || refreshHome.isPending}
					onClick={refreshFeed}
				>
					{refreshHome.isPending ? <Spinner /> : <RefreshCw />} 刷新
				</button>
			</header>
			<div className='sticky-filters'>
				<TrackFilters
					scene={scene}
					source={source}
					onSceneChange={changeScene}
					onSourceChange={setSource}
				/>
				<span className='sticky-filters-label'>
					<SlidersHorizontal aria-hidden='true' /> 场景 · 来源
				</span>
			</div>
			<div className='discover-hero'>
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
				/>
				<WeeklyRank
					rank={weekly.data ?? home.data?.weeklyRank ?? undefined}
					busy={
						(weekly.isLoading || (source !== 'youtube' && home.isPending)) &&
						!weekly.data
					}
					error={weekly.error}
					refreshing={refreshRank.isPending || weekly.isFetching}
					onRefresh={() => refreshRank.mutate()}
					similar={similar}
				/>
			</div>
			<section
				className='content-section'
				aria-labelledby='theme-heading'
			>
				<div className='section-heading'>
					<h2 id='theme-heading'>
						<Tags /> 歌姬 / 主题精选
					</h2>
					{themeId && (
						<button
							type='button'
							className='pill'
							onClick={() => setThemeId(undefined)}
						>
							<ArrowLeft /> 返回推荐
						</button>
					)}
				</div>
				<div className='theme-showcase'>
					{VV_DISCOVER_TAGS.map((tag) => {
						const style: CSSProperties & { '--tag-color': string } = {
							'--tag-color': tag.accentColor,
						}

						return (
							<button
								type='button'
								className='theme-card'
								key={tag.id}
								title={tag.subtitle}
								aria-pressed={tag.id === themeId}
								style={style}
								onClick={() => {
									setThemeId(tag.id)
									setScene(tag.scene)
								}}
							>
								<strong>{tag.name}</strong>
								<small>{tag.subtitle}</small>
							</button>
						)
					})}
				</div>
			</section>
			<section
				className='content-section glass track-panel'
				aria-labelledby='feed-heading'
			>
				<div className='section-heading'>
					<h2 id='feed-heading'>
						<Music2 /> {themeName ?? '推荐歌曲'}
					</h2>
				</div>
				{tracks.length > 0 && (
					<TrackList
						tracks={tracks}
						similar={similar}
					/>
				)}
				<FeedStatus
					busy={feed.isPending}
					error={feed.error}
					onRetry={() => void feed.refetch()}
					empty={!tracks.length && !(themeId && theme.hasNextPage)}
					emptyMessage='当前筛选条件下没有歌曲'
				/>
				{themeId && theme.hasNextPage && (
					<div className='load-more'>
						<button
							type='button'
							className='button'
							disabled={theme.isFetching}
							onClick={() => void theme.fetchNextPage()}
						>
							{theme.isFetchingNextPage && <Spinner />} 加载更多
						</button>
					</div>
				)}
			</section>
		</div>
	)
}

interface WeeklyRankProps {
	rank?: WeeklyVocalRankResult
	busy: boolean
	error: Error | null
	refreshing: boolean
	onRefresh: () => void
	similar: SimilarRadioAction
}

function WeeklyRank({
	rank,
	busy,
	error,
	refreshing,
	onRefresh,
	similar,
}: WeeklyRankProps) {
	const ranked = getWeeklyMainEntries(rank)
	const [expanded, setExpanded] = useState(false)
	const preview = expanded ? ranked : ranked.slice(0, 3)

	return (
		<section
			className='content-section glass track-panel weekly-rank'
			aria-labelledby='weekly-heading'
		>
			<div className='section-heading'>
				<div className='section-title'>
					<h2 id='weekly-heading'>
						<ChartNoAxesColumnIncreasing /> 周刊中V榜
					</h2>
					{rank && <p title={rank.video.title}>{rank.video.title}</p>}
				</div>
				<div className='section-actions'>
					<button
						type='button'
						className='button'
						disabled={!ranked.length}
						onClick={() =>
							playerStore.getState().playQueue(ranked.map(({ track }) => track))
						}
					>
						<Play /> 播放全榜
					</button>
					<IconButton
						label='刷新榜单'
						disabled={refreshing}
						onClick={onRefresh}
					>
						{refreshing ? <Spinner /> : <RefreshCw />}
					</IconButton>
				</div>
			</div>
			{preview.length > 0 && (
				<ol
					className='track-list'
					id='weekly-tracks'
				>
					{preview.map(({ rank: position, track }) => (
						<TrackRow
							key={track.uniqueKey}
							track={track}
							rank={position}
							similar={similar}
							compact
						/>
					))}
				</ol>
			)}
			<FeedStatus
				busy={busy}
				error={rank ? null : error}
				onRetry={onRefresh}
				empty={!ranked.length}
				emptyMessage='暂无周刊榜单'
			/>
			{ranked.length > 3 && (
				<div className='load-more'>
					<button
						type='button'
						className='button'
						aria-expanded={expanded}
						aria-controls='weekly-tracks'
						onClick={() => setExpanded(!expanded)}
					>
						{expanded ? '收起榜单' : '查看完整榜单'}
					</button>
				</div>
			)}
		</section>
	)
}
