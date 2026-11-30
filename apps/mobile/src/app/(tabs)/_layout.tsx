import MaterialIcon from '@react-native-vector-icons/material-design-icons'
import Color from 'color'
import { NativeTabs } from 'expo-router/native-tabs'
import type { NativeTabTriggerProps } from 'expo-router/native-tabs'
import { useContext } from 'react'
import type { ImageSourcePropType } from 'react-native'
import { StyleSheet, View } from 'react-native'
import { useTheme } from 'react-native-paper'
import type { MD3Theme } from 'react-native-paper'

import SkinBottomTabBar from '@/components/navigation/SkinBottomTabBar'
import { useBilibiliDynamicFeedUpdate } from '@/hooks/queries/bilibili/dynamic'
import useSkinStore from '@/hooks/stores/useSkinStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import { NativeTabRailWidthContext } from '@/hooks/ui/useResponsiveLayout'

const searchIcon = MaterialIcon.getImageSourceSync('magnify', 24)
const libraryIcon = MaterialIcon.getImageSourceSync('bookshelf', 24)
const dynamicIcon = MaterialIcon.getImageSourceSync('account-group-outline', 24)
const profileIcon = MaterialIcon.getImageSourceSync('account', 24)

type SkinIcon = { default: string | null; selected: string | null }

function originalAndroidIcons(
	icon: SkinIcon | undefined,
	colors: MD3Theme['colors'],
): NativeTabTriggerProps['unstable_nativeProps'] {
	if (!icon?.default || !icon.selected) return undefined

	return {
		android: {
			// Theme artwork needs a larger canvas than Material's default 24dp icons.
			standardAppearance: {
				tabBarItemIconSize: 50,
				// Fit the artwork into the standard 80dp bar by reducing vertical padding.
				tabBarItemPaddingTop: 3,
				tabBarItemPaddingBottom: 7,
				tabBarBackgroundColor: colors.elevation.level1,
				tabBarItemRippleColor: colors.primary,
				// Keep the indicator's ripple mask while hiding its selected background.
				tabBarItemActiveIndicatorEnabled: true,
				tabBarItemActiveIndicatorColor: 'transparent',
				// Match RNBT's Material indicator instead of scaling it with the artwork.
				tabBarItemActiveIndicatorWidth: 64,
				tabBarItemActiveIndicatorHeight: 32,
				normal: {
					tabBarItemTitleFontColor: colors.onSurfaceVariant,
					tabBarItemIconColor: colors.onSurfaceVariant,
				},
				selected: {
					tabBarItemTitleFontColor: colors.primary,
					tabBarItemIconColor: colors.primary,
				},
			},
			icon: {
				type: 'imageSource',
				imageSource: { uri: icon.default },
				tinting: 'original',
			},
			selectedIcon: {
				type: 'imageSource',
				imageSource: { uri: icon.selected },
				tinting: 'original',
			},
		},
	}
}

function iconSource(icon: SkinIcon | undefined, fallback: ImageSourcePropType) {
	return {
		default: icon?.default ? { uri: icon.default } : fallback,
		selected: icon?.selected ? { uri: icon.selected } : fallback,
	}
}

function nativeIconProps(
	icon: SkinIcon | undefined,
	fallback: ImageSourcePropType,
	colors: MD3Theme['colors'],
): NativeTabTriggerProps['unstable_nativeProps'] {
	const source = iconSource(icon, fallback)

	return {
		...originalAndroidIcons(icon, colors),
		ios: {
			icon: {
				type: 'imageSource',
				imageSource: source.default,
				renderingMode: icon?.default ? 'original' : 'template',
			},
			selectedIcon: {
				type: 'imageSource',
				imageSource: source.selected,
				renderingMode: icon?.selected ? 'original' : 'template',
			},
		},
	}
}

function validColor(value: string | null | undefined, fallback: string) {
	if (!value) return fallback

	try {
		return Color(value).hex()
	} catch {
		return fallback
	}
}

export default function TabLayout() {
	const { colors } = useTheme()
	const activeSkin = useActiveSkin()
	const activeSkinIndex = useSkinStore((state) => state.activeSkinIndex)
	// 宽屏导航栏由根布局渲染；此时隐藏底部 Tab 栏。
	const showRail = useContext(NativeTabRailWidthContext) > 0

	const skin = activeSkin?.skins[activeSkinIndex]
	const icons = skin?.tabBar.icons
	const skinBackground = showRail ? null : skin?.tabBar.background
	const activeColor = validColor(skin?.colors.tailColorSelected, colors.primary)

	const inactiveColor = validColor(
		skin?.colors.tailColor,
		colors.onSurfaceVariant,
	)

	const { data: dynamicFeedUpdate } = useBilibiliDynamicFeedUpdate()
	const showDynamicBadge = (dynamicFeedUpdate?.update_num ?? 0) > 0

	const tabs = [
		{
			name: 'index' as const,
			testID: 'tab-search',
			label: '首页',
			icon: icons?.home,
			fallback: searchIcon,
		},
		{
			name: 'library/[tab]' as const,
			testID: 'tab-library',
			label: '音乐库',
			icon: icons?.library,
			fallback: libraryIcon,
		},
		{
			name: 'dynamic' as const,
			testID: 'tab-dynamic',
			label: '动态',
			icon: icons?.dynamic,
			fallback: dynamicIcon,
			badge: showDynamicBadge,
		},
		{
			name: 'my' as const,
			testID: 'tab-my',
			label: '我的',
			icon: icons?.settings,
			fallback: profileIcon,
		},
	]

	const useSkinTabs = Boolean(
		icons?.home.default &&
		icons.home.selected &&
		icons.library.default &&
		icons.library.selected &&
		icons.settings.default &&
		icons.settings.selected,
	)

	// NativeTabPage's safe area is a margin, so this shows around iOS's floating tab bar.
	const contentStyle = { backgroundColor: colors.background }

	return (
		<View style={styles.layout}>
			<NativeTabs
				hidden={showRail || !!skinBackground}
				tintColor={activeColor}
				backgroundColor={colors.elevation.level1}
				iconColor={{
					default: inactiveColor,
					selected: activeColor,
				}}
				labelStyle={{
					default: { color: inactiveColor },
					selected: { color: activeColor },
				}}
				indicatorColor={useSkinTabs ? 'transparent' : colors.secondaryContainer}
				minimizeBehavior='never'
				backBehavior='initialRoute'
			>
				{tabs.map((tab) => (
					<NativeTabs.Trigger
						key={tab.name}
						name={tab.name}
						testID={tab.testID}
						disableAutomaticContentInsets
						contentStyle={contentStyle}
						unstable_nativeProps={nativeIconProps(
							tab.icon,
							tab.fallback,
							colors,
						)}
					>
						<NativeTabs.Trigger.Label>{tab.label}</NativeTabs.Trigger.Label>
						<NativeTabs.Trigger.Icon
							src={iconSource(tab.icon, tab.fallback)}
							renderingMode={tab.icon?.default ? 'original' : 'template'}
						/>
						{tab.badge ? <NativeTabs.Trigger.Badge /> : null}
					</NativeTabs.Trigger>
				))}
			</NativeTabs>
			{skinBackground && (
				<SkinBottomTabBar
					background={skinBackground}
					activeColor={activeColor}
					inactiveColor={inactiveColor}
					fallbackBackgroundColor={colors.elevation.level1}
					tabs={tabs}
				/>
			)}
		</View>
	)
}

const styles = StyleSheet.create({
	layout: { flex: 1, minWidth: 0 },
})
