import { Image as ExpoImage } from 'expo-image'
import { usePathname, useRouter } from 'expo-router'
import { useState } from 'react'
import type { ImageSourcePropType } from 'react-native'
import { Image, Pressable, StyleSheet, View } from 'react-native'
import { Text, useTheme } from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

interface SkinBottomTabBarProps {
	activeColor: string
	background: string
	fallbackBackgroundColor: string
	inactiveColor: string
	tabs: {
		name: 'index' | 'library/[tab]' | 'dynamic' | 'my'
		label: string
		testID: string
		icon?: { default: string | null; selected: string | null }
		fallback: ImageSourcePropType
		badge?: boolean
	}[]
}

const TAB_BAR_HEIGHT = 64

export default function SkinBottomTabBar({
	activeColor,
	background,
	fallbackBackgroundColor,
	inactiveColor,
	tabs,
}: SkinBottomTabBarProps) {
	const insets = useSafeAreaInsets()
	const { colors } = useTheme()
	const pathname = usePathname()
	const router = useRouter()

	const [libraryPath, setLibraryPath] =
		useState<`/library/${string}`>('/library/0')

	if (pathname.startsWith('/library/') && pathname !== libraryPath) {
		setLibraryPath(`/library/${pathname.slice('/library/'.length)}`)
	}

	const destinations = {
		index: '/',
		'library/[tab]': libraryPath,
		dynamic: '/dynamic',
		my: '/my',
	} as const

	return (
		<View
			style={[
				styles.container,
				{
					backgroundColor: fallbackBackgroundColor,
					height: TAB_BAR_HEIGHT + insets.bottom,
					paddingBottom: insets.bottom,
				},
			]}
		>
			<ExpoImage
				source={background}
				contentFit='fill'
				cachePolicy='memory-disk'
				style={StyleSheet.absoluteFill}
			/>
			<View
				style={styles.tabRow}
				accessibilityRole='tablist'
			>
				{tabs.map((tab) => {
					const destination = destinations[tab.name]

					const focused =
						tab.name === 'library/[tab]'
							? pathname.startsWith('/library')
							: pathname === destination

					const color = focused ? activeColor : inactiveColor
					const image = focused ? tab.icon?.selected : tab.icon?.default

					return (
						<Pressable
							key={tab.name}
							testID={tab.testID}
							onPress={() => router.navigate(destination)}
							accessibilityRole='tab'
							accessibilityState={{ selected: focused }}
							accessibilityLabel={tab.label}
							style={({ pressed }) => [styles.tab, pressed && styles.pressed]}
						>
							<View style={styles.iconContainer}>
								<Image
									source={image ? { uri: image } : tab.fallback}
									resizeMode='contain'
									style={[styles.icon, !image && { tintColor: color }]}
								/>
								{tab.badge && (
									<View
										style={[styles.badge, { backgroundColor: colors.error }]}
									/>
								)}
							</View>
							<Text
								numberOfLines={1}
								style={[styles.label, { color }]}
							>
								{tab.label}
							</Text>
						</Pressable>
					)
				})}
			</View>
		</View>
	)
}

const styles = StyleSheet.create({
	container: {
		overflow: 'hidden',
	},
	tabRow: {
		flexDirection: 'row',
		height: TAB_BAR_HEIGHT,
	},
	tab: {
		flex: 1,
		alignItems: 'center',
		justifyContent: 'center',
		paddingTop: 3,
		paddingHorizontal: 4,
	},
	pressed: {
		opacity: 0.72,
	},
	iconContainer: {
		height: 42,
		width: 52,
		alignItems: 'center',
		justifyContent: 'center',
	},
	icon: {
		height: 42,
		width: 42,
	},
	label: {
		fontSize: 11,
		fontWeight: '600',
		lineHeight: 14,
	},
	badge: {
		position: 'absolute',
		top: 2,
		right: 3,
		minWidth: 9,
		height: 9,
		borderRadius: 5,
		alignItems: 'center',
		justifyContent: 'center',
		paddingHorizontal: 2,
	},
})
