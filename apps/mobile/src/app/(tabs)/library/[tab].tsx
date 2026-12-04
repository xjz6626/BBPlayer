import { useLocalSearchParams } from 'expo-router'
import { useEffect, useState, useTransition } from 'react'
import { Platform, ScrollView, StyleSheet, View } from 'react-native'
import { Text, useTheme } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { TabBar, TabView } from 'react-native-tab-view'

import NativeTabPage from '@/components/NativeTabPage'
import SkinAppbarBackground from '@/components/navigation/SkinAppbarBackground'
import CollectionListComponent from '@/features/library/collection/CollectionList'
import FavoriteFolderListComponent from '@/features/library/favorite/FavoriteFolderList'
import LocalPlaylistListComponent from '@/features/library/local/LocalPlaylistList'
import MultiPageVideosListComponent from '@/features/library/multipage/MultiPageVideosList'
import { VVFilterChip } from '@/features/vv/components/VVFilterChip'
import {
	resolveLibraryTab,
	type BilibiliLibraryTab,
} from '@/features/vv/libraryNavigation'
import { YouTubeLibraryView } from '@/features/youtube/YouTubeLibraryView'
import useSkinForegroundColor from '@/hooks/theme/useSkinForegroundColor'
import { markPerfInteractive } from '@/lib/performance'

export { Tabs } from '@/features/vv/libraryNavigation'

const routes = [
	{ key: 'local', title: '本地歌单', testID: 'library-tab-local' },
	{ key: 'bilibili', title: 'B站收藏', testID: 'library-tab-bilibili' },
	...(Platform.OS === 'android'
		? [{ key: 'youtube', title: 'YT Music', testID: 'library-tab-youtube' }]
		: []),
]

const BILIBILI_TABS: { key: BilibiliLibraryTab; label: string }[] = [
	{ key: 'favorite', label: '收藏夹' },
	{ key: 'collection', label: '合集' },
	{ key: 'multiPage', label: '分 P' },
]

function BilibiliLibraryView({
	tab,
	onChange,
}: {
	tab: BilibiliLibraryTab
	onChange: (tab: BilibiliLibraryTab) => void
}) {
	return (
		<View style={styles.container}>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				style={styles.chipBar}
				contentContainerStyle={styles.chips}
			>
				{BILIBILI_TABS.map((item) => (
					<VVFilterChip
						compact
						key={item.key}
						selected={tab === item.key}
						onPress={() => onChange(item.key)}
					>
						{item.label}
					</VVFilterChip>
				))}
			</ScrollView>
			{tab === 'favorite' ? (
				<FavoriteFolderListComponent />
			) : tab === 'collection' ? (
				<CollectionListComponent />
			) : (
				<MultiPageVideosListComponent />
			)}
		</View>
	)
}

function LibraryContent() {
	const { tab } = useLocalSearchParams<{ tab: string }>()

	const [index, setIndex] = useState(
		() => resolveLibraryTab(tab ?? '0', Platform.OS === 'android')?.index ?? 0,
	)

	const [bilibiliTab, setBilibiliTab] = useState<BilibiliLibraryTab>(
		() =>
			resolveLibraryTab(tab ?? '0', Platform.OS === 'android')?.bilibiliTab ??
			'favorite',
	)

	const [_, startTransition] = useTransition()
	const insets = useSafeAreaInsets()
	const { colors } = useTheme()
	const foreground = useSkinForegroundColor()

	useEffect(() => {
		void markPerfInteractive()
	}, [])
	// Preserve 0=local, 1=favorites, 2=collections, 3=multipage, 4=YouTube.
	useEffect(() => {
		const target = resolveLibraryTab(tab, Platform.OS === 'android')

		if (!target) return
		startTransition(() => {
			setIndex(target.index)
			setBilibiliTab(target.bilibiliTab)
		})
	}, [tab, startTransition])

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<SkinAppbarBackground height={insets.top + 100} />
			<View style={[styles.container, { paddingTop: insets.top + 8 }]}>
				<View style={styles.header}>
					<Text
						variant='headlineSmall'
						style={[styles.title, { color: foreground }]}
					>
						音乐库
					</Text>
				</View>
				<TabView
					navigationState={{ index, routes }}
					lazy
					renderScene={({ route }) =>
						route.key === 'local' ? (
							<LocalPlaylistListComponent />
						) : route.key === 'bilibili' ? (
							<BilibiliLibraryView
								tab={bilibiliTab}
								onChange={setBilibiliTab}
							/>
						) : (
							<YouTubeLibraryView />
						)
					}
					renderTabBar={(props) => (
						<TabBar
							{...props}
							style={styles.tabBar}
							indicatorStyle={{ backgroundColor: colors.onSecondaryContainer }}
							activeColor={colors.onSecondaryContainer}
							inactiveColor={colors.onSurface}
						/>
					)}
					onIndexChange={(next) => startTransition(() => setIndex(next))}
					commonOptions={{
						label: ({ labelText, color, style }) => (
							<Text
								numberOfLines={1}
								style={[style, { color }]}
							>
								{labelText}
							</Text>
						),
					}}
				/>
			</View>
		</View>
	)
}

export default function Library() {
	return (
		<NativeTabPage name='(tabs)/library/[tab]'>
			<LibraryContent />
		</NativeTabPage>
	)
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	header: { minHeight: 56, marginHorizontal: 16, justifyContent: 'center' },
	title: { fontWeight: 'bold' },
	tabBar: { backgroundColor: 'transparent', marginVertical: 8 },
	chipBar: { flexGrow: 0 },
	chips: { paddingHorizontal: 16, paddingVertical: 8, gap: 8 },
})
