import { Orpheus, useSpectrumVisualizerEnabled } from '@bbplayer/orpheus'
import Color from 'color'
import { useRouter } from 'expo-router'
import { Platform, ScrollView, StyleSheet, View } from 'react-native'
import {
	Appbar,
	Icon,
	Text,
	TouchableRipple,
	useTheme,
} from 'react-native-paper'
import { useSafeAreaInsets } from 'react-native-safe-area-context'

import { MenuView } from '@/components/common/FunctionalMenu'
import IconButton from '@/components/common/IconButton'
import SettingsSectionTitle from '@/components/common/SettingsSectionTitle'
import UniversalSwitch from '@/components/common/UniversalSwitch'
import { useSettingsSplit } from '@/components/layout/SettingsNavigation'
import ThemeSection from '@/features/theme/ThemeSection'
import { SceneFilterBar } from '@/features/vv/components/SceneFilterBar'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import useAppStore from '@/hooks/stores/useAppStore'
import useSkinStore from '@/hooks/stores/useSkinStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import { useMenuActions } from '@/hooks/ui/useMenuActions'
import { VV_ACCENT_PRESETS } from '@/lib/theme/vvColorPresets'

export default function AppearanceSettingsPage() {
	const router = useRouter()
	const split = useSettingsSplit()
	const colors = useTheme().colors
	const insets = useSafeAreaInsets()
	const haveTrack = useCurrentTrack()

	const playerBackgroundStyle = useAppStore((state) =>
		state.settings.playerBackgroundStyle === 'fluid' ? 'fluid' : 'gradient',
	)

	const themeMode = useAppStore((state) => state.settings.themeMode)
	const accentPreset = useAppStore((state) => state.settings.accentPreset)
	const defaultVVScene = useAppStore((state) => state.settings.defaultVVScene)
	const activeSkin = useActiveSkin()
	const activeSkinIndex = useSkinStore((state) => state.activeSkinIndex)
	const skinHasAccent = !!activeSkin?.skins[activeSkinIndex]?.colors?.color

	const nowPlayingBarStyle = useAppStore(
		(state) => state.settings.nowPlayingBarStyle,
	)

	const enableSpectrumVisualizer = useSpectrumVisualizerEnabled()
	const setSettings = useAppStore((state) => state.setSettings)

	const themeModeMenu = useMenuActions(
		(['system', 'light', 'dark'] as const).map((mode) => ({
			title: ({ system: '跟随系统', light: '浅色', dark: '深色' } as const)[
				mode
			],
			state: themeMode === mode ? ('on' as const) : ('off' as const),
			onPress: () => setSettings({ themeMode: mode }),
		})),
	)

	const pureWhiteBackground = useAppStore(
		(state) => state.settings.pureWhiteBackground,
	)

	const nowPlayingBarStyleMenu = useMenuActions([
		{
			title: '悬浮（默认）',
			state: nowPlayingBarStyle === 'float' ? 'on' : 'off',
			onPress: () => setSettings({ nowPlayingBarStyle: 'float' }),
		},
		{
			title: '沉浸',
			state: nowPlayingBarStyle === 'bottom' ? 'on' : 'off',
			onPress: () => setSettings({ nowPlayingBarStyle: 'bottom' }),
		},
	])

	const playerBackgroundStyleMenu = useMenuActions([
		{
			title: '流体效果（默认）',
			state: playerBackgroundStyle === 'fluid' ? 'on' : 'off',
			onPress: () => setSettings({ playerBackgroundStyle: 'fluid' }),
		},
		{
			title: '普通渐变',
			state: playerBackgroundStyle === 'gradient' ? 'on' : 'off',
			onPress: () => setSettings({ playerBackgroundStyle: 'gradient' }),
		},
	])

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header>
				{!split && <Appbar.BackAction onPress={() => router.back()} />}
				<Appbar.Content title='外观与主题' />
			</Appbar.Header>
			<ScrollView
				style={styles.scrollView}
				contentContainerStyle={[
					styles.scrollContent,
					{ paddingBottom: insets.bottom + (haveTrack ? 70 + 20 : 20) },
				]}
			>
				<SettingsSectionTitle
					title='VVPlayer 角色主题色'
					first
				/>
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerStyle={styles.presets}
				>
					{VV_ACCENT_PRESETS.map((preset) => {
						const selected = accentPreset === preset.id
						const swatchColor = preset.color ?? colors.primary

						const foreground =
							Color(swatchColor).contrast(Color('#FFFFFF')) >= 4.5
								? '#FFFFFF'
								: '#000000'

						return (
							<TouchableRipple
								key={preset.id}
								style={styles.preset}
								onPress={() => setSettings({ accentPreset: preset.id })}
								accessibilityRole='radio'
								accessibilityLabel={
									preset.id === 'system'
										? '跟随系统 Material You'
										: preset.label
								}
								accessibilityState={{ checked: selected }}
								testID={`accent-preset-${preset.id}`}
							>
								<View style={styles.presetContent}>
									<View
										style={[
											styles.swatchRing,
											{
												borderColor: selected ? colors.primary : 'transparent',
											},
										]}
									>
										<View
											style={[styles.swatch, { backgroundColor: swatchColor }]}
										>
											{selected || preset.id === 'system' ? (
												<Icon
													source={selected ? 'check' : 'theme-light-dark'}
													size={24}
													color={foreground}
												/>
											) : null}
										</View>
									</View>
									<Text variant='labelMedium'>{preset.label}</Text>
								</View>
							</TouchableRipple>
						)
					})}
				</ScrollView>
				<Text
					variant='bodySmall'
					style={styles.themeHint}
				>
					{pureWhiteBackground
						? '纯白背景已生效；关闭后将使用所选角色主题色。'
						: skinHasAccent
							? '当前装扮皮肤的主色优先；停用装扮后将使用所选角色主题色。'
							: '角色主题色即时生效；跟随系统使用 Material You，系统不支持时使用默认色。'}
				</Text>
				<SettingsSectionTitle title='默认发现场景' />
				<Text
					variant='bodySmall'
					style={styles.themeHint}
				>
					打开首页与推荐页时优先展示
				</Text>
				<View style={styles.sceneOptions}>
					<SceneFilterBar
						scene={defaultVVScene}
						onSceneChange={(scene) => setSettings({ defaultVVScene: scene })}
					/>
				</View>
				<SettingsSectionTitle title='显示' />
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text>纯白背景</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							仅用于墨水屏
						</Text>
					</View>
					<UniversalSwitch
						value={pureWhiteBackground}
						onValueChange={(value) =>
							setSettings({ pureWhiteBackground: value })
						}
						testID='pure-white-background-switch'
					/>
				</View>
				<SettingsSectionTitle title='播放器' />
				<View style={styles.settingRow}>
					<View style={styles.settingTextContainer}>
						<Text>显示音频频谱</Text>
						<Text
							variant='bodySmall'
							style={{ color: colors.onSurfaceVariant }}
						>
							在播放器封面周围显示实时音频频谱。杜比全景声音轨直接交给系统或外接设备播放时拿不到音频数据，不显示频谱。
						</Text>
					</View>
					<UniversalSwitch
						value={enableSpectrumVisualizer}
						onValueChange={(value) => {
							Orpheus.isSpectrumVisualizerEnabled = value
						}}
					/>
				</View>
				{Platform.OS === 'android' && (
					<View style={styles.settingRow}>
						<Text>选择底部播放条样式</Text>
						<MenuView {...nowPlayingBarStyleMenu}>
							<IconButton
								icon='palette'
								size={20}
							/>
						</MenuView>
					</View>
				)}
				<View style={styles.settingRow}>
					<Text>选择播放器背景样式</Text>
					<MenuView {...playerBackgroundStyleMenu}>
						<IconButton
							icon='palette'
							size={20}
						/>
					</MenuView>
				</View>

				<View style={styles.settingRow}>
					<Text>浅色与深色模式</Text>
					<MenuView {...themeModeMenu}>
						<IconButton
							icon='theme-light-dark'
							size={20}
						/>
					</MenuView>
				</View>
				<SettingsSectionTitle title='主题' />
				<ThemeSection disabled={pureWhiteBackground} />
			</ScrollView>
		</View>
	)
}

const styles = StyleSheet.create({
	presets: { gap: 8, paddingVertical: 12 },
	preset: { borderRadius: 16 },
	presetContent: { alignItems: 'center', gap: 8, padding: 4, minWidth: 64 },
	swatchRing: { borderWidth: 2, borderRadius: 30, padding: 3 },
	swatch: {
		width: 44,
		height: 44,
		borderRadius: 22,
		alignItems: 'center',
		justifyContent: 'center',
	},
	themeHint: { marginTop: 8 },
	sceneOptions: { marginHorizontal: -16, marginTop: 12 },
	container: {
		flex: 1,
	},
	scrollView: {
		flex: 1,
	},
	scrollContent: {
		paddingHorizontal: 25,
	},
	settingRow: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
		marginTop: 16,
	},
	settingTextContainer: {
		flex: 1,
		marginRight: 16,
	},
})
