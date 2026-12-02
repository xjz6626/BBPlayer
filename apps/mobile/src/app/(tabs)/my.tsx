import type { TrueSheet } from '@lodev09/react-native-true-sheet'
import dayjs from 'dayjs'
import { eq } from 'drizzle-orm'
import { useLiveQuery } from 'drizzle-orm/expo-sqlite'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { useEffect, useRef, useState } from 'react'
import { Platform, ScrollView, StyleSheet, View } from 'react-native'
import { Touchable } from 'react-native-gesture-handler'
import { Icon, List, Text, useTheme } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import IconButton from '@/components/common/IconButton'
import SettingsSectionTitle from '@/components/common/SettingsSectionTitle'
import NativeTabPage from '@/components/NativeTabPage'
import SkinAppbarBackground from '@/components/navigation/SkinAppbarBackground'
import { SyncFailuresSheet } from '@/features/playlist/local/components/SyncFailuresSheet'
import ListeningRecordSection from '@/features/profile/ListeningRecordSection'
import {
	useYouTubeAccount,
	YouTubeAccountDialog,
} from '@/features/youtube/YouTubeAccountDialog'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { usePersonalInformation } from '@/hooks/queries/bilibili/user'
import useAppStore from '@/hooks/stores/useAppStore'
import useSkinStore from '@/hooks/stores/useSkinStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import useSkinForegroundColor from '@/hooks/theme/useSkinForegroundColor'
import { useResponsiveLayout } from '@/hooks/ui/useResponsiveLayout'
import db from '@/lib/db/db'
import * as schema from '@/lib/db/schema'
import { markPerfInteractive } from '@/lib/performance'

function MyPageContent() {
	const { colors } = useTheme()
	const insets = useSafeAreaInsets()
	const { isTwoPane, isCompact: compact } = useResponsiveLayout()
	const router = useRouter()
	const haveTrack = useCurrentTrack()
	const [youtubeAccountVisible, setYouTubeAccountVisible] = useState(false)

	const { data: youtubeAccount, isPending: youtubeAccountPending } =
		useYouTubeAccount()

	const syncFailuresSheetRef = useRef<TrueSheet>(null)

	const { data: syncFailures } = useLiveQuery(
		db
			.select({ id: schema.playlistSyncQueue.id })
			.from(schema.playlistSyncQueue)
			.where(eq(schema.playlistSyncQueue.status, 'failed'))
			.limit(1),
	)

	const headerForegroundColor = useSkinForegroundColor()
	const hasCookie = useAppStore((state) => state.hasBilibiliCookie())
	const cachedProfile = useAppStore((state) => state.bilibiliUserInfo)
	const { data: personalInfo } = usePersonalInformation()
	const profile = hasCookie ? (personalInfo ?? cachedProfile) : undefined
	const activeSkin = useActiveSkin()
	const avatarFrameIndex = useSkinStore((state) => state.activeAvatarFrameIndex)
	const avatarFrame = activeSkin?.avatarFrames[avatarFrameIndex]
	useEffect(() => {
		void markPerfInteractive()
	}, [])

	const chevron = () => (
		<Icon
			source='chevron-right'
			size={24}
			color={colors.onSurfaceVariant}
		/>
	)

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<SkinAppbarBackground height={insets.top + 100} />
			<View
				style={[
					styles.header,
					compact && { paddingBottom: 4 },
					{
						paddingTop: insets.top + 8,
						// 标题行固定 56dp，与其他 Tab 页标题位置一致。
						minHeight: insets.top + 8 + 56 + (compact ? 4 : 12),
					},
				]}
			>
				<Text
					variant='headlineSmall'
					style={[styles.bold, { color: headerForegroundColor }]}
				>
					我的
				</Text>
				<View style={styles.headerActions}>
					<IconButton
						icon='cog-outline'
						accessibilityLabel='设置'
						testID='profile-settings'
						iconColor={headerForegroundColor}
						onPress={() => router.navigate('/settings')}
					/>
				</View>
			</View>
			<ScrollView
				contentContainerStyle={[
					styles.content,
					{ paddingBottom: haveTrack ? 86 : 24 },
				]}
				showsVerticalScrollIndicator={false}
			>
				<View
					style={{
						flexDirection: isTwoPane ? 'row' : 'column',
						gap: isTwoPane ? 32 : 0,
					}}
				>
					<View style={isTwoPane ? { width: 340 } : undefined}>
						<View style={styles.accounts}>
							<Touchable
								testID='my-bilibili-account'
								accessibilityRole='button'
								accessibilityLabel={
									hasCookie ? '管理 Bilibili 账号' : '登录 Bilibili 账号'
								}
								style={[
									styles.accountCard,
									{ backgroundColor: colors.surfaceVariant },
								]}
								onPress={() => router.navigate('/settings/bilibili-account')}
							>
								<Text
									variant='labelLarge'
									style={styles.accountLabel}
								>
									Bilibili 账号
								</Text>
								<View style={styles.avatarWrapper}>
									<Image
										style={styles.avatar}
										source={
											profile?.face
												? { uri: profile.face }
												: require('../../../assets/images/bilibili-default-avatar.jpg')
										}
										cachePolicy='disk'
									/>
									{avatarFrame && (
										<Image
											source={avatarFrame}
											style={styles.avatarFrame}
											contentFit='contain'
											cachePolicy='memory-disk'
										/>
									)}
								</View>
								<Text
									variant='titleMedium'
									style={styles.bold}
									numberOfLines={1}
								>
									{hasCookie ? (profile?.name ?? 'Bilibili 用户') : '尚未登录'}
								</Text>
								<Text
									variant='bodySmall'
									style={{ color: colors.onSurfaceVariant }}
									numberOfLines={2}
								>
									{hasCookie ? '已连接 · 点击管理' : '连接收藏夹与关注动态'}
								</Text>
							</Touchable>
							{Platform.OS === 'android' && (
								<Touchable
									testID='my-youtube-account'
									accessibilityRole='button'
									accessibilityLabel={
										youtubeAccount
											? '管理 YouTube Music 账号'
											: '连接 YouTube Music 账号'
									}
									style={[
										styles.accountCard,
										{ backgroundColor: colors.surfaceVariant },
									]}
									onPress={() => setYouTubeAccountVisible(true)}
								>
									<Text
										variant='labelLarge'
										style={styles.accountLabel}
									>
										YouTube Music 账号
									</Text>
									<View style={styles.avatarWrapper}>
										{youtubeAccount?.avatarUrl ? (
											<Image
												source={youtubeAccount.avatarUrl}
												style={styles.avatar}
												cachePolicy='disk'
											/>
										) : (
											<Icon
												source='youtube'
												size={48}
												color={colors.primary}
											/>
										)}
									</View>
									<Text
										variant='titleMedium'
										style={styles.bold}
										numberOfLines={1}
									>
										{youtubeAccount?.name ??
											(youtubeAccountPending ? '正在读取账号' : '尚未连接')}
									</Text>
									<Text
										variant='bodySmall'
										style={{ color: colors.onSurfaceVariant }}
										numberOfLines={2}
									>
										{youtubeAccount
											? (youtubeAccount.handle ?? '已连接 · 点击管理')
											: '连接歌单与关注歌手'}
									</Text>
								</Touchable>
							)}
						</View>

						{!isTwoPane && <ListeningRecordSection compact={compact} />}
						<SettingsSectionTitle
							title='我的内容'
							first
						/>
						<View>
							{syncFailures.length > 0 && (
								<List.Item
									testID='my-sync-failures'
									title='歌单同步失败'
									left={(props) => (
										<List.Icon
											{...props}
											icon='alert-circle-outline'
											color={colors.error}
										/>
									)}
									right={chevron}
									onPress={() => void syncFailuresSheetRef.current?.present()}
								/>
							)}
							<List.Item
								testID='my-recently-played'
								title='最近常听'
								left={(props) => (
									<List.Icon
										{...props}
										icon='history'
									/>
								)}
								right={chevron}
								onPress={() => router.navigate('/playlist/recently')}
							/>
							<List.Item
								testID='my-following'
								title='我的关注'
								left={(props) => (
									<List.Icon
										{...props}
										icon='account-heart-outline'
									/>
								)}
								right={chevron}
								onPress={() => router.navigate('/following')}
							/>
							<List.Item
								testID='my-downloads'
								title='下载'
								left={(props) => (
									<List.Icon
										{...props}
										icon='download-box-outline'
									/>
								)}
								right={chevron}
								onPress={() => router.navigate('/downloaded')}
							/>
							<List.Item
								testID='my-to-view'
								title='稍后再看'
								left={(props) => (
									<List.Icon
										{...props}
										icon='clock-outline'
									/>
								)}
								right={chevron}
								onPress={() =>
									router.navigate(
										hasCookie
											? '/playlist/remote/toview'
											: '/settings/bilibili-account',
									)
								}
							/>
							<List.Item
								testID='my-on-this-day'
								title='那月今日'
								left={(props) => (
									<List.Icon
										{...props}
										icon='calendar-month-outline'
									/>
								)}
								right={chevron}
								onPress={() =>
									router.navigate(
										`/history/${dayjs().subtract(1, 'month').format('YYYY-MM-DD')}`,
									)
								}
							/>
						</View>
					</View>
					{isTwoPane && (
						<View style={{ flex: 1, minWidth: 0 }}>
							<ListeningRecordSection compact={compact} />
						</View>
					)}
				</View>
			</ScrollView>
			<SyncFailuresSheet ref={syncFailuresSheetRef} />
			{Platform.OS === 'android' && (
				<YouTubeAccountDialog
					visible={youtubeAccountVisible}
					onDismiss={() => setYouTubeAccountVisible(false)}
				/>
			)}
		</View>
	)
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	header: {
		paddingHorizontal: 16,
		paddingBottom: 12,
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	headerActions: { flexDirection: 'row', alignItems: 'center' },
	content: { paddingHorizontal: 16 },
	bold: { fontWeight: 'bold' },
	accounts: { flexDirection: 'row', gap: 12, paddingVertical: 8 },
	accountLabel: { minHeight: 40 },
	accountCard: { flex: 1, minWidth: 0, padding: 14, borderRadius: 20, gap: 10 },
	avatarWrapper: {
		width: 48,
		height: 48,
		alignItems: 'center',
		justifyContent: 'center',
	},
	avatar: { width: 48, height: 48, borderRadius: 24 },
	avatarFrame: { position: 'absolute', width: 64, height: 64 },
})

export default function MyPage() {
	return (
		<NativeTabPage name='(tabs)/my'>
			<MyPageContent />
		</NativeTabPage>
	)
}
