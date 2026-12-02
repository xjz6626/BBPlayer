import type { TrueSheet } from '@lodev09/react-native-true-sheet'
import { eq } from 'drizzle-orm'
import { useLiveQuery } from 'drizzle-orm/expo-sqlite'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import {
	useCallback,
	useDeferredValue,
	useEffect,
	useRef,
	useState,
} from 'react'
import {
	Keyboard,
	Platform,
	StyleSheet,
	ToastAndroid,
	View,
} from 'react-native'
import { Touchable } from 'react-native-gesture-handler'
import { useMMKVObject } from 'react-native-mmkv'
import { Searchbar, Text, useTheme } from 'react-native-paper'
import { useAnimatedRef } from 'react-native-reanimated'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import IconButton from '@/components/common/IconButton'
import { alert } from '@/components/modals/AlertModal'
import NativeTabPage from '@/components/NativeTabPage'
import SkinAppbarBackground from '@/components/navigation/SkinAppbarBackground'
import SearchSuggestions, {
	type SearchHistoryItem,
} from '@/features/home/SearchSuggestions'
import { SyncFailuresSheet } from '@/features/playlist/local/components/SyncFailuresSheet'
import { HomeDiscoverContent } from '@/features/vv/components/HomeDiscoverContent'
import { YouTubeAccountButton } from '@/features/youtube/YouTubeAccountButton'
import { usePersonalInformation } from '@/hooks/queries/bilibili/user'
import useAppStore from '@/hooks/stores/useAppStore'
import useSkinStore from '@/hooks/stores/useSkinStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import { useAppIncomingShare } from '@/hooks/useAppIncomingShare'
import db from '@/lib/db/db'
import * as schema from '@/lib/db/schema'
import { markPerfInteractive } from '@/lib/performance'
import { toastAndLogError } from '@/utils/error-handling'
import {
	matchSearchStrategies,
	navigateWithSearchStrategy,
} from '@/utils/search'

const SEARCH_HISTORY_KEY = 'bilibili_search_history'
const MAX_SEARCH_HISTORY = 10

const getGreetingMsg = () => {
	const hour = new Date().getHours()

	if (hour >= 0 && hour < 6) return '凌晨好'

	if (hour >= 6 && hour < 12) return '早上好'

	if (hour >= 12 && hour < 18) return '下午好'

	if (hour >= 18 && hour < 24) return '晚上好'

	return '你好'
}

function HomePage() {
	const theme = useTheme()
	const { colors } = theme
	const insets = useSafeAreaInsets()
	const router = useRouter()
	const [searchQuery, setSearchQuery] = useState('')
	const deferredSearchQuery = useDeferredValue(searchQuery)

	const [searchHistory, setSearchHistory] =
		useMMKVObject<SearchHistoryItem[]>(SEARCH_HISTORY_KEY)

	const [isLoading, setIsLoading] = useState(false)
	const [searchFocused, setSearchFocused] = useState(false)

	const { resolvedSharedPayloads, isResolving, clearSharedPayloads } =
		useAppIncomingShare()

	const enableMinimalistMode = useAppStore(
		(state) => state.settings.enableMinimalistMode,
	)

	const activeSkin = useActiveSkin()

	const activeAvatarFrameIndex = useSkinStore(
		(state) => state.activeAvatarFrameIndex,
	)

	const searchBarRef = useAnimatedRef<View>()
	const syncFailuresSheetRef = useRef<TrueSheet>(null)

	const { data: personalInfo } = usePersonalInformation()

	const { data: syncFailures } = useLiveQuery(
		db
			.select({ id: schema.playlistSyncQueue.id })
			.from(schema.playlistSyncQueue)
			.where(eq(schema.playlistSyncQueue.status, 'failed'))
			.limit(1),
	)

	const hasSyncFailures = (syncFailures?.length ?? 0) > 0

	useEffect(() => {
		void markPerfInteractive()
	}, [])

	const greeting = getGreetingMsg()

	const saveSearchHistory = useCallback(
		(history: SearchHistoryItem[]) => {
			try {
				setSearchHistory(history)
			} catch (error) {
				toastAndLogError('保存搜索历史失败', error, 'UI.Home')
			}
		},
		[setSearchHistory],
	)

	const addSearchHistory = useCallback(
		(query: string) => {
			if (!query.trim()) return

			const newItem: SearchHistoryItem = {
				id: `history_${Date.now()}`,
				text: query,
				timestamp: Date.now(),
			}

			const currentHistory = searchHistory ?? []

			const existingIndex = currentHistory.findIndex(
				(item) => item.text.toLowerCase() === query.toLowerCase(),
			)

			let newHistory: SearchHistoryItem[]

			if (existingIndex !== -1) {
				newHistory = [
					newItem,
					...currentHistory.filter(
						(item) => item.text.toLowerCase() !== query.toLowerCase(),
					),
				]
			} else {
				newHistory = [newItem, ...currentHistory]
			}

			if (newHistory.length > MAX_SEARCH_HISTORY) {
				newHistory = newHistory.slice(0, MAX_SEARCH_HISTORY)
			}

			saveSearchHistory(newHistory)
		},
		[searchHistory, saveSearchHistory],
	)

	const handleEnter = useCallback(
		async (query: string) => {
			if (!query.trim()) return
			Keyboard.dismiss()
			setIsLoading(true)
			const addToHistory = await matchSearchStrategies(query)
			const needAddToHistory = navigateWithSearchStrategy(addToHistory, router)

			if (needAddToHistory === 1) {
				addSearchHistory(query)
			}

			setIsLoading(false)
			setSearchQuery('')
			setSearchFocused(false)
		},
		[addSearchHistory, router],
	)

	const handleSuggestionPress = useCallback(
		(query: string) => {
			void handleEnter(query)
		},
		[handleEnter],
	)

	const handleClearHistory = useCallback(() => {
		alert(
			'清空搜索历史？',
			'确定要清空吗？',
			[
				{ text: '取消' },
				{
					text: '确定',
					onPress: () => {
						setSearchHistory([])
					},
				},
			],
			{ cancelable: true },
		)
	}, [setSearchHistory])

	const handleRemoveHistoryItem = useCallback(
		(id: string) => {
			const item = searchHistory?.find((h) => h.id === id)

			if (!item) return
			alert(
				'删除搜索历史？',
				`确定要删除「${item.text}」吗？`,
				[
					{ text: '取消' },
					{
						text: '确定',
						onPress: () => {
							const newHistory = searchHistory?.filter((h) => h.id !== id)
							setSearchHistory(newHistory)
						},
					},
				],
				{ cancelable: true },
			)
		},
		[searchHistory, setSearchHistory],
	)

	useEffect(() => {
		if (resolvedSharedPayloads.length === 0) return

		if (resolvedSharedPayloads.length > 1) {
			if (Platform.OS === 'android') {
				ToastAndroid.show('收到多个共享内容，已忽略', ToastAndroid.SHORT)
			} else {
				alert(
					'收到多个共享内容，已忽略',
					'当前版本仅支持处理单个共享内容，已忽略其他内容',
					[{ text: '确定' }],
				)
			}
		}

		const data = resolvedSharedPayloads[0]
		let query: string | undefined

		if (data.shareType === 'text') {
			query = data.value
		}

		if (!query) {
			clearSharedPayloads()

			return
		}

		clearSharedPayloads()
		void handleEnter(query)
	}, [resolvedSharedPayloads, clearSharedPayloads, handleEnter])

	if (isResolving) {
		return (
			<View
				style={[
					styles.container,
					{
						backgroundColor: colors.background,
						justifyContent: 'center',
						alignItems: 'center',
					},
				]}
			>
				<ActivityIndicator
					size='large'
					color={colors.primary}
				/>
			</View>
		)
	}

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<SkinAppbarBackground height={insets.top + 100} />
			{/*顶部欢迎区域*/}
			<View
				style={{
					flex: 1,
					paddingTop: insets.top,
				}}
			>
				<View
					style={[
						styles.greetingContainer,
						{ paddingHorizontal: 16, height: 56 },
					]}
				>
					<View style={{ flex: 1, minWidth: 0 }}>
						<Text
							variant='headlineSmall'
							style={styles.headline}
						>
							VVPlayer
						</Text>
						<Text
							variant='bodyMedium'
							numberOfLines={1}
							style={{ color: colors.onSurfaceVariant }}
						>
							{greeting}，{personalInfo?.name || '陌生人'}
						</Text>
					</View>
					<View style={styles.headerRight}>
						{hasSyncFailures && (
							<IconButton
								icon='alert-circle'
								size={22}
								iconColor={colors.error}
								onPress={() => void syncFailuresSheetRef.current?.present()}
							/>
						)}
						<YouTubeAccountButton />
						<Touchable
							accessibilityLabel='Bilibili 账号'
							androidRipple={{}}
							onPress={() => router.push('/settings/bilibili-account')}
							style={styles.avatarButton}
						>
							<Image
								style={styles.avatarImage}
								source={
									personalInfo?.face
										? { uri: personalInfo.face }
										: // oxlint-disable-next-line @typescript-eslint/no-require-imports
											require('../../../assets/images/bilibili-default-avatar.jpg')
								}
								cachePolicy={'disk'}
							/>
							{activeSkin?.avatarFrames[activeAvatarFrameIndex] ? (
								<Image
									style={styles.avatarFrame}
									source={activeSkin.avatarFrames[activeAvatarFrameIndex]}
									contentFit='contain'
									cachePolicy='memory-disk'
								/>
							) : null}
						</Touchable>
					</View>
				</View>

				<View style={styles.searchSection}>
					{/* 搜索栏 */}
					<View style={styles.searchbarContainer}>
						<View ref={searchBarRef}>
							<Searchbar
								placeholder={
									'搜索中V / 日V / 动漫歌曲，或粘贴 B站 / YouTube 链接'
								}
								onChangeText={setSearchQuery}
								value={searchQuery}
								icon={isLoading ? 'loading' : 'magnify'}
								onClearIconPress={() => setSearchQuery('')}
								onSubmitEditing={() => handleEnter(searchQuery)}
								onFocus={() => router.navigate('/search')}
								onBlur={() => setSearchFocused(false)}
								elevation={0}
								mode='bar'
								style={[
									styles.searchbar,
									{ backgroundColor: colors.surfaceVariant },
								]}
								testID='search-bar'
							/>
						</View>
						<SearchSuggestions
							query={deferredSearchQuery}
							visible={searchFocused || searchQuery.length > 0}
							onSuggestionPress={handleSuggestionPress}
							searchBarRef={searchBarRef}
							searchHistory={searchHistory}
							onClearHistory={handleClearHistory}
							onRemoveHistoryItem={handleRemoveHistoryItem}
						/>
					</View>
				</View>

				{/* 快捷操作与内容区，加上 ScrollView 让它可滚动 */}
				{!enableMinimalistMode && <HomeDiscoverContent />}
			</View>
			<SyncFailuresSheet ref={syncFailuresSheetRef} />
		</View>
	)
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
	},
	greetingContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	headline: {
		fontWeight: 'bold',
	},
	avatarButton: {
		width: 48,
		height: 48,
		alignItems: 'center',
		justifyContent: 'center',
	},
	headerRight: {
		flexDirection: 'row',
		alignItems: 'center',
	},
	avatarImage: {
		width: 40,
		height: 40,
		borderRadius: 20,
	},
	avatarFrame: {
		position: 'absolute',
		width: 54,
		height: 54,
	},
	searchSection: {
		marginTop: 16,
	},
	searchbarContainer: {
		paddingTop: 10,
		paddingHorizontal: 16,
		paddingBottom: 8,
	},
	searchbar: {
		borderRadius: 9999,
	},
	scrollContent: {
		paddingTop: 16,
	},
})

export default function HomeTab() {
	return (
		<NativeTabPage name='(tabs)/index'>
			<HomePage />
		</NativeTabPage>
	)
}
