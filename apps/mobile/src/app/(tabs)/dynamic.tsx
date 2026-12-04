import { LegendList } from '@legendapp/list/react-native'
import { useFocusEffect, useRouter } from 'expo-router'
import { useCallback, useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { Button, SegmentedButtons, Text, useTheme } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import IconButton from '@/components/common/IconButton'
import NativeTabPage from '@/components/NativeTabPage'
import SkinAppbarBackground from '@/components/navigation/SkinAppbarBackground'
import ThemedRefreshControl, {
	ThemedRefreshIndicator,
} from '@/components/theme/ThemedRefreshControl'
import { UnifiedDynamicCard } from '@/features/vv/components/UnifiedDynamicCard'
import { UnifiedFollowingSelector } from '@/features/vv/components/UnifiedFollowingSelector'
import { VVFilterChip } from '@/features/vv/components/VVFilterChip'
import {
	useVVUnifiedDynamicFeed,
	type DynamicSourceTab,
	type UnifiedFollowedCreator,
} from '@/features/vv/dynamicFeed'
import { resolveInitialDynamicSource } from '@/features/vv/dynamicFeedLogic'
import { useUnifiedTrackActions } from '@/features/vv/useUnifiedTrackActions'
import {
	useYouTubeAccount,
	YouTubeAccountDialog,
} from '@/features/youtube/YouTubeAccountDialog'
import { dismissBilibiliDynamicFeedUpdate } from '@/hooks/queries/bilibili/dynamic'
import useAppStore from '@/hooks/stores/useAppStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'

function DynamicFeedPage() {
	const router = useRouter()
	const insets = useSafeAreaInsets()
	const { colors } = useTheme()
	const skin = useActiveSkin()
	const [manualSource, setManualSource] = useState<DynamicSourceTab>()
	const hasBilibili = useAppStore((state) => state.hasBilibiliCookie())
	const { data: account } = useYouTubeAccount()

	const source =
		manualSource ??
		resolveInitialDynamicSource(
			{ bilibili: hasBilibili, youtube: !!account },
			Platform.OS === 'android',
		)

	const [creator, setCreator] = useState<UnifiedFollowedCreator>()

	const filterNoise = useAppStore(
		(state) => state.settings.filterNonMusicDynamics,
	)

	const setSettings = useAppStore((state) => state.setSettings)
	const [refreshing, setRefreshing] = useState(false)
	const [accountVisible, setAccountVisible] = useState(false)
	const feed = useVVUnifiedDynamicFeed(source, creator, filterNoise)
	const actions = useUnifiedTrackActions()
	const android = Platform.OS === 'android'

	const requiresLogin = feed.requiresLogin

	const connectBilibili = () =>
		router.push('/settings/bilibili-account/qrcode-login')

	useFocusEffect(
		useCallback(() => {
			dismissBilibiliDynamicFeedUpdate()
		}, []),
	)

	const refresh = async () => {
		setRefreshing(true)

		try {
			await feed.refetch()
		} finally {
			setRefreshing(false)
		}
	}

	const selectSource = (value: string) => {
		if (value !== 'bilibili' && value !== 'youtube') return
		setManualSource(value)
		setCreator(undefined)
	}

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<SkinAppbarBackground height={insets.top + 100} />
			<View style={[styles.content, { paddingTop: insets.top + 8 }]}>
				<View style={styles.header}>
					<Text
						variant='headlineSmall'
						style={styles.title}
					>
						关注动态
					</Text>
					<View style={styles.tools}>
						<VVFilterChip
							compact
							selected={filterNoise}
							icon={filterNoise ? 'filter-check' : 'filter-outline'}
							onPress={() =>
								setSettings({ filterNonMusicDynamics: !filterNoise })
							}
							accessibilityLabel='过滤杂项'
							accessibilityState={{ checked: filterNoise }}
							testID='dynamic-filter-noise'
						>
							过滤杂项
						</VVFilterChip>
						<IconButton
							icon='refresh'
							accessibilityLabel='刷新动态'
							disabled={refreshing || requiresLogin}
							onPress={() => void refresh()}
						/>
					</View>
				</View>
				{android ? (
					<SegmentedButtons
						style={styles.sourceTabs}
						value={source}
						onValueChange={selectSource}
						buttons={[
							{
								value: 'bilibili',
								label: 'Bilibili',
								testID: 'dynamic-source-bilibili',
							},
							{
								value: 'youtube',
								label: 'YT Music',
								testID: 'dynamic-source-youtube',
							},
						]}
					/>
				) : null}
				{requiresLogin && feed.accountPending ? (
					<View style={styles.center}>
						<ActivityIndicator size='large' />
					</View>
				) : requiresLogin ? (
					<View style={styles.center}>
						<Text
							variant='titleMedium'
							style={styles.centerText}
						>
							{source === 'youtube'
								? '连接 YouTube Music，追更关注歌手的新作'
								: '登录 B 站账号，查看关注动态'}
						</Text>
						{source !== 'youtube' ? (
							<Button
								mode='contained'
								onPress={connectBilibili}
							>
								登录 Bilibili
							</Button>
						) : null}
						{android && source !== 'bilibili' ? (
							<Button
								mode={source === 'youtube' ? 'contained' : 'outlined'}
								onPress={() => setAccountVisible(true)}
							>
								连接 YouTube Music
							</Button>
						) : null}
					</View>
				) : (
					<>
						<UnifiedFollowingSelector
							creators={feed.creators}
							selectedKey={feed.selectedCreator?.key}
							onSelect={setCreator}
							hasNextPage={feed.hasNextFollowingPage}
							isFetchingNextPage={feed.isFetchingNextFollowingPage}
							onEndReached={feed.fetchNextFollowingPage}
						/>
						<LegendList
							data={feed.items}
							recycleItems
							keyExtractor={(item) => item.id}
							renderItem={({ item }) => (
								<UnifiedDynamicCard
									entry={item}
									actions={actions}
									skin={skin}
								/>
							)}
							extraData={actions}
							onEndReached={() => {
								if (feed.hasNextPage) void feed.fetchNextPage()
							}}
							onEndReachedThreshold={0.4}
							refreshControl={
								<ThemedRefreshControl
									refreshing={refreshing}
									onRefresh={refresh}
								/>
							}
							contentContainerStyle={styles.listContent}
							ListHeaderComponent={
								<>
									<ThemedRefreshIndicator refreshing={refreshing} />

									{feed.errors.length > 0 ? (
										<View style={styles.notice}>
											<Text style={{ color: colors.onSurfaceVariant }}>
												{feed.errors.join('\n')}
											</Text>
											<Button onPress={() => void refresh()}>重试</Button>
										</View>
									) : null}
								</>
							}
							ListFooterComponent={
								feed.isFetchingNextPage ? (
									<ActivityIndicator
										size='small'
										style={styles.footer}
									/>
								) : feed.hasNextPage ? (
									<Button onPress={() => void feed.fetchNextPage()}>
										加载更多动态
									</Button>
								) : null
							}
							ListEmptyComponent={
								<View style={styles.empty}>
									{feed.isPending ? (
										<ActivityIndicator size='large' />
									) : (
										<Text style={{ color: colors.onSurfaceVariant }}>
											{feed.errors.length
												? '暂时无法加载动态，请重试'
												: filterNoise
													? '暂无音乐动态，可以关闭「过滤杂项」看看'
													: '暂无关注动态'}
										</Text>
									)}
								</View>
							}
						/>
					</>
				)}
			</View>
			{android ? (
				<YouTubeAccountDialog
					visible={accountVisible}
					onDismiss={() => setAccountVisible(false)}
				/>
			) : null}
		</View>
	)
}

const styles = StyleSheet.create({
	sourceTabs: { marginHorizontal: 16, marginBottom: 8 },
	container: { flex: 1 },
	content: { flex: 1 },
	header: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		alignItems: 'center',
		justifyContent: 'space-between',
		paddingHorizontal: 16,
		paddingBottom: 8,
		gap: 4,
	},
	tools: { flexDirection: 'row', alignItems: 'center' },
	title: { fontWeight: 'bold' },
	center: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		gap: 12,
		padding: 24,
	},
	centerText: { textAlign: 'center' },
	listContent: { paddingTop: 6, paddingBottom: 96 },
	footer: { margin: 20 },
	empty: { alignItems: 'center', padding: 32 },
	notice: { padding: 16, gap: 4 },
})

export default function DynamicTab() {
	return (
		<NativeTabPage name='(tabs)/dynamic'>
			<DynamicFeedPage />
		</NativeTabPage>
	)
}
