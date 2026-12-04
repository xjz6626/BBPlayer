// oxlint-disable-next-line import/no-unassigned-import
import 'dayjs/locale/zh-cn'

import { WeeklyHeatMap } from '@bbplayer/heatmap'
import Color from 'color'
import dayjs from 'dayjs'
import { Image } from 'expo-image'
import { router } from 'expo-router'
import { useState } from 'react'
import { Platform, ScrollView, StyleSheet, View } from 'react-native'
import { useMMKVBoolean } from 'react-native-mmkv'
import {
	Button,
	Chip,
	IconButton,
	Surface,
	Text,
	TouchableRipple,
	useTheme,
} from 'react-native-paper'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import { getVVDiscoverTags } from '@/features/vv/catalog'
import { SceneFilterBar } from '@/features/vv/components/SceneFilterBar'
import { UnifiedTrackCard } from '@/features/vv/components/UnifiedTrackCard'
import { UnifiedTrackRow } from '@/features/vv/components/UnifiedTrackRow'
import { YouTubeDiscoverShelves } from '@/features/vv/components/YouTubeDiscoverShelves'
import {
	getWeeklyMainEntries,
	useVVDiscoverFeed,
	useVVWeeklyRank,
} from '@/features/vv/recommendations'
import type {
	MusicSourceFilter,
	UnifiedMusicTrack,
	VVScene,
} from '@/features/vv/types'
import { useUnifiedTrackActions } from '@/features/vv/useUnifiedTrackActions'
import { useVVPlayback } from '@/features/vv/useVVPlayback'
import { useEnrichYouTubeTrackTags } from '@/features/vv/youtubeTagEnrichment'
import {
	useYouTubeAccount,
	YouTubeAccountDialog,
} from '@/features/youtube/YouTubeAccountDialog'
import { usePlayHistoryHeatmap } from '@/hooks/queries/playHistory'
import { useRecentPlaylists } from '@/hooks/queries/useRecentPlaylists'
import useAppStore from '@/hooks/stores/useAppStore'
import { MAX_WIDTH, useResponsiveLayout } from '@/hooks/ui/useResponsiveLayout'
import {
	getPlayHistoryHeatmapRange,
	PLAY_HISTORY_HEATMAP_WEEK_STARTS_ON,
} from '@/utils/playHistoryDateRange'

export function HomeDiscoverContent() {
	const theme = useTheme()
	const { colors } = theme
	const { isTablet } = useResponsiveLayout()
	const defaultScene = useAppStore((state) => state.settings.defaultVVScene)
	const [scene, setScene] = useState<VVScene>(defaultScene)
	const [sourceFilter, setSourceFilter] = useState<MusicSourceFilter>('all')

	const [heatmapCollapsed, setHeatmapCollapsed] = useMMKVBoolean(
		'vv.home.heatmapCollapsed',
	)

	const [accountVisible, setAccountVisible] = useState(false)
	const loggedIn = useAppStore((state) => state.hasBilibiliCookie())
	const feed = useVVDiscoverFeed(scene, sourceFilter)
	const enrichedTracks = useEnrichYouTubeTrackTags(feed.tracks)

	const showWeekly =
		(scene === 'all' || scene === 'cn_vocaloid') && sourceFilter !== 'youtube'

	const weekly = useVVWeeklyRank(showWeekly)
	const weeklyEntries = getWeeklyMainEntries(weekly.data)
	const weeklyTracks = weeklyEntries.map((entry) => entry.track)
	const range = getPlayHistoryHeatmapRange()
	const heatmap = usePlayHistoryHeatmap(range)
	const { data: recent } = useRecentPlaylists()
	const { data: account } = useYouTubeAccount()
	const actions = useUnifiedTrackActions()
	const playback = useVVPlayback()

	const play = (item: UnifiedMusicTrack) => {
		void actions.playNow(item).catch(() => undefined)
	}

	const quickLinks = [
		{
			label: 'VV 漫游',
			icon: 'radio-tower',
			onPress: () =>
				playback.mutate({ kind: 'mix', tracks: feed.tracks, scene }),
		},
		{
			label: '周刊中V榜',
			icon: 'podium',
			onPress: () => router.push('/weekly-rank'),
		},
		{
			label: '最近常听',
			icon: 'history',
			onPress: () => router.push('/playlist/recently'),
		},
		{
			label: '那月今日',
			icon: 'calendar-month',
			onPress: () =>
				router.push(
					`/history/${dayjs().subtract(1, 'month').format('YYYY-MM-DD')}`,
				),
		},
		{
			label: '离线下载',
			icon: 'download',
			onPress: () => router.push('/downloaded'),
		},
		...(loggedIn
			? [
					{
						label: '稍后再看',
						icon: 'clock-outline',
						onPress: () => router.push('/playlist/remote/toview'),
					},
				]
			: []),
	]

	return (
		<ScrollView
			style={styles.scroll}
			contentContainerStyle={[
				styles.content,
				{ maxWidth: isTablet ? MAX_WIDTH.content : undefined },
			]}
			showsVerticalScrollIndicator={false}
		>
			<SceneFilterBar
				scene={scene}
				onSceneChange={setScene}
				sourceFilter={sourceFilter}
				onSourceFilterChange={setSourceFilter}
			/>
			<View>
				<View style={styles.heading}>
					<Text variant='titleSmall'>听歌足迹</Text>
					<IconButton
						icon={heatmapCollapsed ? 'chevron-down' : 'chevron-up'}
						accessibilityLabel={
							heatmapCollapsed ? '展开听歌热力图' : '折叠听歌热力图'
						}
						onPress={() => setHeatmapCollapsed(!heatmapCollapsed)}
					/>
				</View>
				{!heatmapCollapsed && (
					<WeeklyHeatMap
						data={heatmap.data ?? {}}
						startDate={range.startDate}
						endDate={range.endDate}
						weekStartsOn={PLAY_HISTORY_HEATMAP_WEEK_STARTS_ON}
						cellSize={16}
						cellGap={4}
						cellRadius={4}
						initialScrollEnd
						locale='zh-cn'
						headerTextFormat='M月'
						onCellPress={({ date }) =>
							router.push(`/history/${dayjs(date).format('YYYY-MM-DD')}`)
						}
						scheme={theme.dark ? 'dark' : 'light'}
						cellColor={{
							1: Color(colors.primary).alpha(0.2).rgb().string(),
							2: Color(colors.primary).alpha(0.4).rgb().string(),
							3: Color(colors.primary).alpha(0.6).rgb().string(),
							4: colors.primary,
						}}
						cellDefaultColor={colors.surfaceVariant}
						headerTextColor={colors.onSurfaceVariant}
						sidebarTextColor={colors.onSurfaceVariant}
						scrollStyle={styles.heatmap}
					/>
				)}
			</View>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={styles.cards}
			>
				{quickLinks.map((entry) => (
					<Button
						key={entry.label}
						icon={entry.icon}
						mode='contained-tonal'
						onPress={entry.onPress}
						disabled={entry.label === 'VV 漫游' && playback.isPending}
					>
						{entry.label}
					</Button>
				))}
			</ScrollView>
			<View style={styles.section}>
				<Text
					variant='titleMedium'
					style={styles.title}
				>
					歌姬 / 流派直达
				</Text>
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerStyle={styles.cards}
				>
					{getVVDiscoverTags(scene).map((tag) => (
						<Chip
							key={tag.id}
							style={{
								borderColor: tag.accentColor,
								borderWidth: 2,
								backgroundColor: Color(tag.accentColor)
									.alpha(theme.dark ? 0.18 : 0.12)
									.rgb()
									.string(),
							}}
							onPress={() =>
								router.push({
									pathname: '/discover/[tag]',
									params: { tag: tag.id },
								})
							}
						>
							{tag.name}
						</Chip>
					))}
				</ScrollView>
			</View>
			{showWeekly && (
				<Surface
					elevation={0}
					style={[
						styles.weekly,
						{ backgroundColor: colors.secondaryContainer },
					]}
				>
					<Text variant='titleMedium'>周刊虚拟歌手中文曲榜精选</Text>
					{weekly.data ? (
						<>
							<View style={styles.weeklyHeader}>
								<Image
									source={weekly.data.video.cover}
									style={styles.weeklyCover}
									contentFit='cover'
								/>
								<View style={styles.weeklyInfo}>
									<Text variant='titleLarge'>
										{weekly.data.video.issue
											? `第 ${weekly.data.video.issue} 期`
											: '本周精选'}
									</Text>
									<Text
										variant='bodySmall'
										numberOfLines={2}
									>
										{weekly.data.video.title}
									</Text>
								</View>
							</View>
							{weeklyEntries
								.filter((entry) => entry.rank <= 3)
								.map(({ track, rank }) => (
									<View
										key={track.uniqueKey}
										style={styles.rankRow}
									>
										<Text variant='labelLarge'>TOP {rank}</Text>
										<View style={styles.rankTrack}>
											<UnifiedTrackRow
												item={track}
												onPress={play}
												menuItems={actions.buildMenuItems(track)}
											/>
										</View>
									</View>
								))}
							<View style={styles.buttons}>
								<Button
									icon='play'
									disabled={!weeklyTracks.length || playback.isPending}
									mode='contained'
									onPress={() =>
										playback.mutate({
											kind: 'all',
											tracks: weeklyTracks,
											scene: 'cn_vocaloid',
										})
									}
								>
									播放全部
								</Button>
								<Button onPress={() => router.push('/weekly-rank')}>
									完整榜单
								</Button>
							</View>
						</>
					) : weekly.isPending ? (
						<ActivityIndicator />
					) : (
						<Button
							onPress={() => {
								void weekly.refetch()
							}}
						>
							周刊暂时加载失败，点击重试
						</Button>
					)}
				</Surface>
			)}
			<View style={styles.section}>
				<View style={styles.heading}>
					<Text variant='titleMedium'>为你精选</Text>
					<Button onPress={() => router.push('/recommendations')}>
						查看更多
					</Button>
				</View>
				{feed.isPending ? (
					<ActivityIndicator />
				) : feed.tracks.length ? (
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={styles.cards}
					>
						{enrichedTracks.map((track) => (
							<UnifiedTrackCard
								key={track.uniqueKey}
								item={track}
								onPress={play}
								menuItems={actions.buildMenuItems(track)}
								size={isTablet ? 180 : 160}
							/>
						))}
					</ScrollView>
				) : (
					<View style={styles.empty}>
						<Text>
							{feed.isError ? '推荐暂时不可用' : '这个场景暂时没有推荐'}
						</Text>
						<Button
							onPress={() => {
								void feed.refetch()
							}}
						>
							重新加载
						</Button>
					</View>
				)}
			</View>
			{Platform.OS === 'android' &&
				scene !== 'cn_vocaloid' &&
				sourceFilter !== 'bilibili' && (
					<View style={styles.section}>
						<Text
							variant='titleMedium'
							style={styles.title}
						>
							YouTube Music 精选栏目
						</Text>
						{!account && (
							<Button
								icon='youtube'
								compact
								onPress={() => setAccountVisible(true)}
							>
								登录获取个性化日V/动漫推荐
							</Button>
						)}
						<YouTubeDiscoverShelves shelves={feed.youtubeShelves} />
					</View>
				)}
			{!!recent?.length && (
				<View style={styles.section}>
					<Text
						variant='titleMedium'
						style={styles.title}
					>
						近期歌单
					</Text>
					<ScrollView
						horizontal
						showsHorizontalScrollIndicator={false}
						contentContainerStyle={styles.cards}
					>
						{recent.map((playlist) => (
							<TouchableRipple
								key={playlist.id}
								style={[
									styles.playlist,
									{ backgroundColor: colors.surfaceVariant },
								]}
								onPress={() => router.push(`/playlist/local/${playlist.id}`)}
							>
								<View>
									<CoverWithPlaceHolder
										id={playlist.id}
										title={playlist.title}
										cover={playlist.coverUrl}
										size={148}
										borderRadius={0}
									/>
									<View style={styles.playlistInfo}>
										<Text
											variant='titleSmall'
											numberOfLines={2}
										>
											{playlist.title}
										</Text>
										<Text variant='bodySmall'>{playlist.itemCount} 首</Text>
									</View>
								</View>
							</TouchableRipple>
						))}
					</ScrollView>
				</View>
			)}
			<YouTubeAccountDialog
				visible={accountVisible}
				onDismiss={() => setAccountVisible(false)}
			/>
		</ScrollView>
	)
}

const styles = StyleSheet.create({
	scroll: { flex: 1 },
	content: {
		paddingTop: 16,
		paddingBottom: 160,
		gap: 24,
		width: '100%',
		alignSelf: 'center',
	},
	heading: {
		paddingHorizontal: 16,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	title: { paddingHorizontal: 16 },
	section: { gap: 12 },
	cards: { paddingHorizontal: 16, gap: 12 },
	heatmap: { marginHorizontal: 16 },
	weekly: { marginHorizontal: 16, padding: 16, gap: 14, borderRadius: 24 },
	weeklyHeader: { flexDirection: 'row', alignItems: 'center', gap: 16 },
	weeklyCover: { width: 100, height: 72, borderRadius: 12 },
	weeklyInfo: { flex: 1, gap: 6 },
	rankRow: { flexDirection: 'row', alignItems: 'center', gap: 8 },
	rankTrack: { flex: 1 },
	buttons: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
	empty: { alignItems: 'center', padding: 16 },
	playlist: { width: 148, borderRadius: 16, overflow: 'hidden' },
	playlistInfo: { padding: 12, gap: 6 },
})
