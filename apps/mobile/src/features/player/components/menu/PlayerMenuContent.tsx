import { DownloadState, Orpheus } from '@bbplayer/orpheus'
import { useRouter } from 'expo-router'
import { useCallback, type ReactNode } from 'react'
import {
	Linking,
	Platform,
	View,
	type StyleProp,
	type ViewStyle,
} from 'react-native'
import SquircleView from 'react-native-fast-squircle'
import { Icon, List, Text, TouchableRipple, useTheme } from 'react-native-paper'

import { usePlayerRadio } from '@/features/player/hooks/usePlayerRadio'
import {
	getPlayerArtistTarget,
	playerTrackToYouTubeSong,
} from '@/features/vv/playerTargets'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { useBatchDownloadStatus } from '@/hooks/queries/orpheus'
import { playbackContextStore$ } from '@/hooks/stores/playbackContextStore'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { switchPlayerMode } from '@/lib/player/playbackSession'
import { toastAndLogError } from '@/utils/error-handling'
import { getInternalPlayUri } from '@/utils/player'
import toast from '@/utils/toast'

export interface PlayerMenuContentProps {
	onAction: (action: () => void) => void
}

export function HighFreqRow({
	children,
	style,
}: {
	children: ReactNode
	style?: StyleProp<ViewStyle>
}) {
	return (
		<View
			style={[
				{
					flexDirection: 'row',
					paddingHorizontal: 12,
					width: '100%',
				},
				style,
			]}
		>
			{children}
		</View>
	)
}

export function HighFreqButton({
	icon,
	label,
	onPress,
	testID,
}: {
	icon: string
	label: string
	onPress: () => void
	testID?: string
}) {
	const { colors } = useTheme()

	return (
		<SquircleView
			style={{
				borderRadius: 20,
				overflow: 'hidden',
				backgroundColor: colors.elevation.level2,
				flex: 1,
				marginHorizontal: 4,
			}}
			cornerSmoothing={0.6}
		>
			<TouchableRipple
				onPress={onPress}
				style={{ flex: 1 }}
				testID={testID}
			>
				<View
					style={{
						alignItems: 'center',
						justifyContent: 'center',
						paddingVertical: 16,
						height: 80,
					}}
				>
					<Icon
						source={icon}
						size={28}
					/>
					<Text
						variant='labelMedium'
						style={{ marginTop: 8 }}
					>
						{label}
					</Text>
				</View>
			</TouchableRipple>
		</SquircleView>
	)
}

export function PlayerDownloadButton({ onAction }: PlayerMenuContentProps) {
	const currentTrack = useCurrentTrack()
	const trackId = currentTrack?.uniqueKey

	const { data: downloadStatus } = useBatchDownloadStatus(
		trackId ? [trackId] : [],
	)

	const downloadHandler = useCallback(async () => {
		if (!currentTrack) {
			toast.error('为什么 currentTrack 不存在？')

			return
		}

		const url = getInternalPlayUri(currentTrack)

		if (!url) {
			toast.error('获取内部播放地址失败')

			return
		}

		const artistName = currentTrack.artist?.name
		const artworkUrl = currentTrack.coverUrl ?? undefined

		try {
			await Orpheus.downloadTrack({
				id: currentTrack.uniqueKey,
				url: url,
				title: currentTrack.title,
				artist: artistName,
				artwork: artworkUrl,
				duration: currentTrack.duration,
			})
			toast.success('已添加到下载队列')
		} catch (e) {
			toastAndLogError(
				'下载音频失败',
				e,
				'Features.Player.PlayerFunctionalMenu',
			)
		}
	}, [currentTrack])

	return (
		<HighFreqButton
			testID='player-menu-download'
			icon='download'
			label={
				downloadStatus?.[trackId ?? ''] === DownloadState.COMPLETED
					? '重新下载'
					: '下载'
			}
			onPress={() => onAction(downloadHandler)}
		/>
	)
}

export function SharedTrackActions({
	onAction: handleAction,
}: PlayerMenuContentProps) {
	const currentTrack = useCurrentTrack()
	const router = useRouter()
	const openModal = useModalStore((state) => state.open)
	const { startRadio, isStarting } = usePlayerRadio(currentTrack)

	return (
		<>
			{currentTrack?.source === 'bilibili' && (
				<List.Item
					testID='player-menu-add-to-bilibili-fav'
					title='添加到 bilibili 收藏夹'
					left={(props) => (
						<List.Icon
							{...props}
							icon='playlist-plus'
						/>
					)}
					onPress={() =>
						handleAction(() => {
							if (!currentTrack) return
							openModal('AddVideoToBilibiliFavorite', {
								bvid: currentTrack.bilibiliMetadata.bvid,
							})
						})
					}
				/>
			)}
			{currentTrack?.source === 'youtube' && Platform.OS === 'android' && (
				<>
					<List.Item
						testID='player-menu-add-to-youtube-playlist'
						title='添加到 YouTube Music 歌单'
						left={(props) => (
							<List.Icon
								{...props}
								icon='playlist-plus'
							/>
						)}
						onPress={() =>
							handleAction(() => {
								openModal('AddSongToYouTubePlaylist', {
									song: playerTrackToYouTubeSong(currentTrack),
								})
							})
						}
					/>
					<List.Item
						testID='player-menu-open-youtube-music'
						title='在 YouTube Music 中打开'
						left={(props) => (
							<List.Icon
								{...props}
								icon='open-in-new'
							/>
						)}
						onPress={() =>
							handleAction(() => {
								void Linking.openURL(
									`https://music.youtube.com/watch?v=${encodeURIComponent(currentTrack.youtubeMetadata.videoId)}`,
								).catch((error) =>
									toastAndLogError(
										'打开 YouTube Music 失败',
										error,
										'Player.YouTube',
									),
								)
							})
						}
					/>
				</>
			)}
			{(currentTrack?.source === 'bilibili' ||
				currentTrack?.source === 'youtube') && (
				<List.Item
					testID='player-menu-start-radio'
					title='开启相似漫游 Radio'
					disabled={isStarting}
					left={(props) => (
						<List.Icon
							{...props}
							icon='radio-tower'
						/>
					)}
					onPress={() => handleAction(() => void startRadio())}
				/>
			)}
			<List.Item
				testID='player-menu-add-to-local-playlist'
				title='添加到本地歌单'
				left={(props) => (
					<List.Icon
						{...props}
						icon='playlist-plus'
					/>
				)}
				onPress={() =>
					handleAction(() => {
						if (!currentTrack) return
						openModal('UpdateTrackLocalPlaylists', { track: currentTrack })
					})
				}
			/>
			<List.Item
				testID='player-menu-edit-metadata'
				title='编辑信息'
				left={(props) => (
					<List.Icon
						{...props}
						icon='pencil'
					/>
				)}
				onPress={() =>
					handleAction(() => {
						if (!currentTrack) return
						openModal('EditTrackMetadata', { track: currentTrack })
					})
				}
			/>
			<List.Item
				testID='player-menu-view-artist'
				title='查看作者'
				left={(props) => (
					<List.Icon
						{...props}
						icon='account-music'
					/>
				)}
				onPress={() =>
					handleAction(() => {
						if (!currentTrack) return
						const target = getPlayerArtistTarget(currentTrack)

						if (target) router.navigate(target)
						else toast.error('没有找到作者信息')
					})
				}
			/>
			{currentTrack?.source === 'bilibili' && (
				<List.Item
					testID='player-menu-view-video'
					title='查看视频详情'
					left={(props) => (
						<List.Icon
							{...props}
							icon='open-in-new'
						/>
					)}
					onPress={() =>
						handleAction(() => {
							if (!currentTrack) return
							router.navigate({
								pathname: '/playlist/remote/multipage/[bvid]',
								params: { bvid: currentTrack.bilibiliMetadata.bvid },
							})
						})
					}
				/>
			)}
		</>
	)
}

export function ShareSongAction({
	onAction: handleAction,
}: PlayerMenuContentProps) {
	const currentTrack = useCurrentTrack()
	const openModal = useModalStore((state) => state.open)

	return (
		<List.Item
			testID='player-menu-share'
			title='分享歌曲'
			left={(props) => (
				<List.Icon
					{...props}
					icon='share-variant-outline'
				/>
			)}
			onPress={() =>
				handleAction(() => {
					if (!currentTrack) return
					openModal('SongShare', undefined)
				})
			}
		/>
	)
}

/** 播放状态的数据只有 Android 原生会给，iOS 上不显示入口 */
export function PlaybackStatusAction({ onAction }: PlayerMenuContentProps) {
	const router = useRouter()

	if (Platform.OS !== 'android') return null

	return (
		<List.Item
			testID='player-menu-playback-status'
			title='播放状态'
			description='音质、解码和输出链路'
			left={(props) => (
				<List.Icon
					{...props}
					icon='waveform'
				/>
			)}
			onPress={() => onAction(() => router.navigate('/playback-status'))}
		/>
	)
}

export function PlayerModeSwitch({ onAction }: PlayerMenuContentProps) {
	return (
		<List.Item
			testID='player-menu-switch-mode'
			title='切换播放器模式'
			left={(props) => (
				<List.Icon
					{...props}
					icon='swap-horizontal'
				/>
			)}
			onPress={() => {
				const currentMode = playbackContextStore$.context.mode.peek()

				if (!currentMode) return
				const mode = currentMode === 'podcast' ? 'music' : 'podcast'
				const label = mode === 'podcast' ? '播客' : '音乐'
				onAction(() =>
					useModalStore.getState().open('Alert', {
						title: `切换到${label}模式？`,
						message: `仅在本次播放中使用${label}模式，不会更改歌单偏好或默认设置。重新开始播放时，将按歌单偏好或默认设置选择模式。`,
						buttons: [
							{ text: '取消' },
							{
								text: '切换',
								onPress: () => {
									void switchPlayerMode(mode).catch((error: unknown) =>
										toastAndLogError('更新播放设置失败', error, 'Player.Mode'),
									)
								},
							},
						],
					}),
				)
			}}
		/>
	)
}
