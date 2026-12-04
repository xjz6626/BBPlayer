import { useIsPlaying, useSpectrumVisualizerEnabled } from '@bbplayer/orpheus'
import { Computed } from '@legendapp/state/react'
import type { ImageRef } from 'expo-image'
import { Image } from 'expo-image'
import { LinearGradient } from 'expo-linear-gradient'
import { useEffect, useState } from 'react'
import { Pressable, StyleSheet, TouchableOpacity, View } from 'react-native'
import SquircleView from 'react-native-fast-squircle'
import { Button, Text, TouchableRipple, useTheme } from 'react-native-paper'

import IconButton from '@/components/common/IconButton'
import SkinThumbUpBurst from '@/components/theme/SkinThumbUpBurst'
import { SpectrumVisualizer } from '@/features/player/components/visuals/SpectrumVisualizer'
import { useYouTubePlayerActions } from '@/features/player/hooks/useYouTubePlayerActions'
import { SingerTagBadges } from '@/features/vv/components/SingerTagBadges'
import { SourceBadge } from '@/features/vv/components/SourceBadge'
import { YouTubeAccountDialog } from '@/features/youtube/YouTubeAccountDialog'
import { useToggleDefaultFavorite } from '@/hooks/mutations/bilibili/favorite'
import { useModifyUserRelation } from '@/hooks/mutations/bilibili/user'
import { useThumbUpVideo } from '@/hooks/mutations/bilibili/video'
import useCurrentTrack from '@/hooks/player/useCurrentTrack'
import { useGetFavoriteForOneVideo } from '@/hooks/queries/bilibili/favorite'
import {
	usePersonalInformation,
	useUserRelation,
} from '@/hooks/queries/bilibili/user'
import { useGetVideoIsThumbUp } from '@/hooks/queries/bilibili/video'
import { playbackContextStore$ } from '@/hooks/stores/playbackContextStore'
import useAppStore from '@/hooks/stores/useAppStore'
import useActiveSkin from '@/hooks/theme/useActiveSkin'
import useResolvedColorScheme from '@/hooks/theme/useResolvedColorScheme'
import {
	SQUIRCLE_RADIUS_RATIO,
	SQUIRCLE_CORNER_SMOOTHING,
} from '@/theme/dimensions'
import { getGradientColors } from '@/utils/color'
import toast from '@/utils/toast'

export function TrackInfo({
	onArtistPress,
	onPressCover,
	coverRef,
}: {
	onArtistPress: () => void
	onPressCover?: () => void
	coverRef: ImageRef | null
}) {
	const { colors } = useTheme()
	const [coverArea, setCoverArea] = useState({ width: 0, height: 0 })

	const colorScheme = useResolvedColorScheme()
	const isDark: boolean = colorScheme === 'dark'

	const currentTrack = useCurrentTrack()
	const youtube = useYouTubePlayerActions(currentTrack)
	const isPlaying = useIsPlaying()
	const [isTitleExpanded, setIsTitleExpanded] = useState(false)
	const [favoriteBurstSignal, setFavoriteBurstSignal] = useState(0)
	const [thumbUpBurstSignal, setThumbUpBurstSignal] = useState(0)
	const activeSkin = useActiveSkin()
	const pureWhiteBackground = useAppStore((s) => s.settings.pureWhiteBackground)

	const enableSpectrumVisualizer = useSpectrumVisualizerEnabled()

	const { data: isThumbUp, isPending: isThumbUpPending } = useGetVideoIsThumbUp(
		currentTrack?.source === 'bilibili'
			? currentTrack?.bilibiliMetadata.bvid
			: undefined,
	)

	const { mutate: doThumbUpAction } = useThumbUpVideo()

	const isBilibiliVideo = currentTrack?.source === 'bilibili'
	const bvid = isBilibiliVideo ? currentTrack.bilibiliMetadata.bvid : ''

	const uploaderMid =
		isBilibiliVideo && currentTrack.artist?.remoteId
			? Number(currentTrack.artist.remoteId)
			: undefined

	const { data: personalInformation } = usePersonalInformation()

	const { data: favoriteFolders, isFetching: isFavoriteStatusFetching } =
		useGetFavoriteForOneVideo(bvid, personalInformation?.mid)

	const defaultFavoriteFolder =
		favoriteFolders?.find((folder) => ((folder.attr ?? 0) >> 1) % 2 === 0) ??
		favoriteFolders?.[0]

	const isInDefaultFavorite = defaultFavoriteFolder?.fav_state === 1

	const {
		mutate: toggleDefaultFavorite,
		isPending: isFavoriteMutationPending,
	} = useToggleDefaultFavorite()

	const { data: relation, isPending: isRelationPending } =
		useUserRelation(uploaderMid)

	const { mutate: modifyRelation, isPending: isRelationMutationPending } =
		useModifyUserRelation()

	const isFollowed = relation?.attribute === 2 || relation?.attribute === 6

	const canFollow =
		!!uploaderMid && personalInformation?.mid !== uploaderMid && !!relation

	const { color1, color2 } = getGradientColors(
		currentTrack?.title ?? '',
		isDark,
	)

	const firstChar =
		currentTrack &&
		(currentTrack.title.length > 0
			? currentTrack?.title.charAt(0).toUpperCase()
			: undefined)

	const onThumbUpPress = () => {
		if (isThumbUpPending || !isBilibiliVideo || !currentTrack) return

		if (!isThumbUp) {
			setThumbUpBurstSignal((signal) => signal + 1)
		}

		doThumbUpAction({
			bvid: currentTrack.bilibiliMetadata.bvid,
			like: !isThumbUp,
		})
	}

	const onFavoritePress = () => {
		if (!bvid || isFavoriteStatusFetching || isFavoriteMutationPending) {
			return
		}

		if (!personalInformation?.mid) {
			toast.error('请先登录 bilibili 账号')

			return
		}

		if (!defaultFavoriteFolder) {
			toast.error('还没有可用的收藏夹')

			return
		}

		toggleDefaultFavorite(
			{
				bvid,
				folderId: defaultFavoriteFolder.id,
				favorite: !isInDefaultFavorite,
			},
			{
				onSuccess: () => {
					if (!isInDefaultFavorite) {
						setFavoriteBurstSignal((signal) => signal + 1)
					}
				},
			},
		)
	}

	const onFollowPress = () => {
		if (!uploaderMid || !canFollow || isRelationMutationPending) return
		modifyRelation({ mid: uploaderMid, follow: !isFollowed })
	}

	useEffect(() => {
		setIsTitleExpanded(false)
	}, [currentTrack?.uniqueKey])

	if (!currentTrack) return null

	return (
		<View style={styles.container}>
			<Computed>
				{() => {
					const podcast = playbackContextStore$.context.mode.get() === 'podcast'
					// Reserve space for the spectrum outside the circle as well as cover padding.
					const coverPadding = !podcast && enableSpectrumVisualizer ? 80 : 24

					const coverSize = Math.max(
						0,
						Math.min(
							coverArea.width - (podcast ? 80 : 120),
							coverArea.height - coverPadding,
							480,
						),
					)

					const showCover = !podcast || coverSize >= 96

					const coverBorderRadius = podcast
						? coverSize * SQUIRCLE_RADIUS_RATIO
						: coverSize / 2

					return (
						<Pressable
							style={[
								styles.coverContainer,
								// Keep the original cover block height on roomy screens; shrink on small ones.
								{ maxHeight: Math.max(0, coverArea.width - 32) },
							]}
							onLayout={({ nativeEvent }) => setCoverArea(nativeEvent.layout)}
							onPress={onPressCover}
						>
							{!pureWhiteBackground &&
								!podcast &&
								enableSpectrumVisualizer &&
								coverSize > 0 && (
									<View
										style={[
											StyleSheet.absoluteFill,
											{ alignItems: 'center', justifyContent: 'center' },
										]}
									>
										<SpectrumVisualizer
											isPlaying={isPlaying}
											size={coverSize}
											color={colors.primary}
										/>
									</View>
								)}
							{showCover && (
								<TouchableOpacity
									activeOpacity={0.8}
									onPress={onPressCover}
									disabled={!onPressCover}
									accessibilityRole={onPressCover ? 'button' : 'image'}
									accessibilityLabel={
										onPressCover
											? podcast
												? '查看字幕'
												: '查看歌词'
											: '歌曲封面'
									}
									style={{ width: coverSize, height: coverSize }}
									testID='player-cover'
								>
									<SquircleView
										style={{
											width: coverSize,
											height: coverSize,
											borderRadius: coverBorderRadius,
											overflow: 'hidden',
										}}
										cornerSmoothing={SQUIRCLE_CORNER_SMOOTHING}
									>
										{pureWhiteBackground ? (
											<View
												style={[
													styles.coverGradient,
													{ backgroundColor: colors.background },
												]}
												testID='player-cover-placeholder'
											>
												<Text>
													{onPressCover
														? podcast
															? '查看字幕'
															: '查看歌词'
														: '歌曲封面'}
												</Text>
											</View>
										) : !coverRef ? (
											<LinearGradient
												colors={[color1, color2]}
												style={[
													styles.coverGradient,
													{ borderRadius: coverBorderRadius },
												]}
												start={{ x: 0, y: 0 }}
												end={{ x: 1, y: 1 }}
											>
												<Text
													style={[
														styles.coverPlaceholderText,
														{ fontSize: Math.max(1, coverSize * 0.45) },
													]}
												>
													{firstChar}
												</Text>
											</LinearGradient>
										) : (
											<Image
												source={coverRef}
												style={{
													width: coverSize,
													height: coverSize,
													borderRadius: coverBorderRadius,
												}}
												recyclingKey={currentTrack.uniqueKey}
												cachePolicy={'disk'}
												transition={300}
											/>
										)}
									</SquircleView>
								</TouchableOpacity>
							)}
						</Pressable>
					)
				}}
			</Computed>

			<View style={styles.trackInfoContainer}>
				<View style={styles.trackTitleContainer}>
					<View style={styles.trackTitleTextContainer}>
						<TouchableRipple
							onPress={() => setIsTitleExpanded((expanded) => !expanded)}
						>
							<Text
								variant='titleLarge'
								style={styles.trackTitle}
								numberOfLines={isTitleExpanded ? 3 : 1}
								ellipsizeMode='tail'
							>
								{currentTrack.title}
							</Text>
						</TouchableRipple>
						<View style={styles.artistRow}>
							{currentTrack.artist?.name && (
								<TouchableRipple
									testID='player-artist'
									onPress={onArtistPress}
									style={styles.artistName}
								>
									<Text
										variant='bodyMedium'
										style={{ color: colors.onSurfaceVariant }}
										numberOfLines={1}
									>
										{currentTrack.artist.name}
									</Text>
								</TouchableRipple>
							)}
							{(currentTrack.source === 'bilibili' ||
								currentTrack.source === 'youtube') && (
								<SourceBadge
									source={currentTrack.source}
									style={styles.sourceBadge}
								/>
							)}
							{currentTrack.source === 'youtube' && (
								<SingerTagBadges
									eager
									videoId={currentTrack.youtubeMetadata.videoId}
									title={currentTrack.title}
									artistName={currentTrack.artist?.name}
								/>
							)}
							{youtube.canFollow && (
								<Button
									testID='player-youtube-follow'
									compact
									mode={youtube.followed ? 'text' : 'outlined'}
									disabled={youtube.followPending}
									onPress={youtube.toggleFollow}
									style={styles.followButton}
								>
									{youtube.followed ? '已关注' : '关注'}
								</Button>
							)}
							{canFollow && (
								<Button
									compact
									mode={isFollowed ? 'text' : 'outlined'}
									disabled={isRelationPending || isRelationMutationPending}
									onPress={onFollowPress}
									style={styles.followButton}
								>
									{isFollowed ? '已关注' : '关注'}
								</Button>
							)}
						</View>
					</View>
					{isBilibiliVideo && (
						<View style={styles.thumbUpButtonContainer}>
							<SkinThumbUpBurst
								skin={activeSkin}
								playSignal={thumbUpBurstSignal + favoriteBurstSignal}
							/>
							<IconButton
								testID='player-thumb-up'
								icon={isThumbUp ? 'heart' : 'heart-outline'}
								size={24}
								iconColor={isThumbUp ? colors.error : colors.onSurfaceVariant}
								onPress={onThumbUpPress}
							/>
							<IconButton
								testID='player-default-favorite'
								icon={isInDefaultFavorite ? 'bookmark' : 'bookmark-outline'}
								iconColor={
									isInDefaultFavorite ? colors.error : colors.onSurfaceVariant
								}
								disabled={isFavoriteStatusFetching}
								loading={isFavoriteMutationPending}
								onPress={onFavoritePress}
							/>
						</View>
					)}
					{youtube.isYouTube && (
						<View style={styles.thumbUpButtonContainer}>
							<IconButton
								testID='player-youtube-like'
								accessibilityLabel={youtube.liked ? '取消喜欢' : '喜欢歌曲'}
								icon={youtube.liked ? 'heart' : 'heart-outline'}
								size={24}
								iconColor={
									youtube.liked ? colors.error : colors.onSurfaceVariant
								}
								disabled={youtube.likePending}
								onPress={youtube.toggleLike}
							/>
							<IconButton
								testID='player-youtube-add-to-playlist'
								accessibilityLabel='添加到 YouTube Music 歌单'
								icon='playlist-plus'
								iconColor={colors.onSurfaceVariant}
								onPress={youtube.addToPlaylist}
							/>
						</View>
					)}
				</View>
			</View>
			<YouTubeAccountDialog
				visible={youtube.accountVisible}
				onDismiss={youtube.dismissAccount}
			/>
		</View>
	)
}

const styles = StyleSheet.create({
	container: {
		flex: 1,
		minHeight: 0,
		// 封面被 maxHeight 限制时，把封面与标题整体居中，而不是在标题下方留出大片空白。
		justifyContent: 'center',
	},
	coverContainer: {
		alignItems: 'center',
		justifyContent: 'center',
		flex: 1,
		minHeight: 0,
	},
	coverGradient: {
		flex: 1,
		justifyContent: 'center',
		alignItems: 'center',
	},
	coverPlaceholderText: {
		fontWeight: 'bold',
		color: 'rgba(255, 255, 255, 0.7)',
	},
	trackInfoContainer: {
		flexShrink: 0,
		paddingHorizontal: 24,
	},
	trackTitleContainer: {
		flexDirection: 'row',
		alignItems: 'center',
		justifyContent: 'space-between',
	},
	trackTitleTextContainer: {
		flex: 1,
		marginRight: 8,
	},
	trackTitle: {
		fontWeight: 'bold',
	},
	artistRow: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		alignItems: 'center',
		gap: 8,
	},
	artistName: {
		flexShrink: 1,
	},
	sourceBadge: { alignSelf: 'center' },
	followButton: {
		minWidth: 64,
	},
	thumbUpButtonContainer: {
		position: 'relative',
	},
})
