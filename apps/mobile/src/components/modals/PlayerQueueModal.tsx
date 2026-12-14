import { TvFocusScope } from '@bbplayer/native'
import type { Track as OrpheusTrack } from '@bbplayer/orpheus'
import { Orpheus } from '@bbplayer/orpheus'
import { Icon } from '@expo/ui'
import type { LegendListRef } from '@legendapp/list/react-native'
import { LegendList } from '@legendapp/list/react-native'
import {
	TrueSheet,
	type TrueSheetProps,
} from '@lodev09/react-native-true-sheet'
import Color from 'color'
import type { RefObject } from 'react'
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Platform, View } from 'react-native'
import {
	GestureDetector,
	GestureHandlerRootView,
	Touchable,
	usePanGesture,
} from 'react-native-gesture-handler'
import { Text, useTheme } from 'react-native-paper'
import Animated, {
	useAnimatedStyle,
	useSharedValue,
} from 'react-native-reanimated'

import CoverWithPlaceHolder from '@/components/common/CoverWithPlaceHolder'
import { MenuView } from '@/components/common/FunctionalMenu'
import IconButton from '@/components/common/IconButton'
import { alert } from '@/components/modals/AlertModal'
import { SourceBadge } from '@/features/vv/components/SourceBadge'
import { favoriteYouTubeQueueTracks } from '@/features/vv/queueFavorite'
import { youtubeTagCache } from '@/features/vv/youtubeTagEnrichment'
import {
	getEditableYouTubePlaylists,
	createYouTubePlaylist,
	addSongToYouTubePlaylist,
	getYouTubePlaylistVideoIds,
	likeYouTubeSong,
	youtubeCloudKey,
} from '@/features/youtube/api'
import type { YouTubeSongItem } from '@/features/youtube/types'
import { useYouTubeAccount } from '@/features/youtube/YouTubeAccountDialog'
import useCurrentTrackIdHook from '@/hooks/player/useCurrentTrackId'
import { useIsCurrentTrack } from '@/hooks/player/useIsCurrentTrack'
import { favoriteListQueryKeys } from '@/hooks/queries/bilibili/favorite'
import { usePlayerQueue, useShuffleMode } from '@/hooks/queries/orpheus'
import { useModalStore } from '@/hooks/stores/useModalStore'
import { usePlayerQueueSheetStore } from '@/hooks/stores/usePlayerQueueSheetStore'
import usePlayerStore from '@/hooks/stores/usePlayerStore'
import { useDeferredSheetAction } from '@/hooks/ui/useDeferredSheetAction'
import { useMenuActions } from '@/hooks/ui/useMenuActions'
import { queryClient } from '@/lib/config/queryClient'
import { clearPlaybackQueue } from '@/lib/player/playbackSession'
import { toastAndLogError } from '@/utils/error-handling'
import * as Haptics from '@/utils/haptics'
import log from '@/utils/log'
import { resolveTrackCover } from '@/utils/trackCover'

const CLEAR_QUEUE_ICON = Icon.select({
	ios: 'trash',
	android: import('@expo/material-symbols/delete.xml'),
})

const REVERSE_QUEUE_ICON = Icon.select({
	ios: 'arrow.up.arrow.down',
	android: import('@expo/material-symbols/swap_vert.xml'),
})

const SAVE_QUEUE_ICON = Icon.select({
	ios: 'square.and.arrow.down',
	android: import('@expo/material-symbols/save.xml'),
})

const ROW_HEIGHT = 64
const EDGE_ZONE = 64
const SCROLL_STEP = 8

import { useBatchAddToDefaultFavorite } from '@/hooks/mutations/bilibili/favorite'
import { usePersonalInformation } from '@/hooks/queries/bilibili/user'
import useAppStore from '@/hooks/stores/useAppStore'
import toast from '@/utils/toast'

const TrackItem = memo(
	({
		track,
		onSwitchTrack,
		onRemoveTrack,
		onDragStart,
		onDragUpdate,
		onDragEnd,
		isDragging,
		index,
	}: {
		track: OrpheusTrack
		onSwitchTrack: (index: number) => void
		onRemoveTrack: (index: number) => void
		onDragStart: (index: number, translationY: number, touchY: number) => void
		onDragUpdate: (translationY: number) => void
		onDragEnd: () => void
		isDragging: boolean
		index: number
	}) => {
		const colors = useTheme().colors
		const isCurrentTrack = useIsCurrentTrack(track.id)

		const source = track.id.startsWith('bilibili::')
			? 'bilibili'
			: track.id.startsWith('youtube::')
				? 'youtube'
				: null

		const dragPan = usePanGesture({
			activateAfterLongPress: 300,
			runOnJS: true,
			onActivate: (event) => onDragStart(index, event.translationY, event.y),
			onUpdate: (event) => onDragUpdate(event.translationY),
			onFinalize: onDragEnd,
		})

		return (
			<GestureDetector gesture={dragPan}>
				<View
					collapsable={false}
					style={{
						backgroundColor: isCurrentTrack
							? colors.elevation.level5
							: undefined,
						overflow: 'hidden',
						height: ROW_HEIGHT,
						opacity: isDragging ? 0.35 : 1,
						flexDirection: 'row',
						alignItems: 'center',
					}}
				>
					<Touchable
						style={{ flex: 1 }}
						focusable
						accessibilityRole='button'
						accessibilityLabel={track.title}
						testID={`player-queue-track-${index}`}
						androidRipple={{}}
						onPress={() => onSwitchTrack(index)}
					>
						<View
							style={{
								flexDirection: 'row',
								alignItems: 'center',
								justifyContent: 'space-between',
								padding: 8,
								flex: 1,
							}}
						>
							<CoverWithPlaceHolder
								id={track.id}
								title={track.title ?? ''}
								cover={resolveTrackCover(track.id, track.artwork)}
								size={40}
							/>
							<View
								style={{
									paddingRight: 0,
									flex: 1,
									marginLeft: 12,
									flexDirection: 'column',
								}}
							>
								<Text
									variant='bodyMedium'
									numberOfLines={1}
									style={{ fontWeight: 'bold' }}
								>
									{track.title}
								</Text>
								<View
									style={{ flexDirection: 'row', alignItems: 'center', gap: 6 }}
								>
									{source && (
										<SourceBadge
											source={source}
											style={{ paddingVertical: 0 }}
										/>
									)}
									<Text
										variant='bodySmall'
										numberOfLines={1}
										style={{ flex: 1 }}
									>
										{track.artist ?? '未知作者'}
									</Text>
								</View>
							</View>
						</View>
					</Touchable>
					<IconButton
						testID={`player-queue-remove-track-${index}`}
						icon='close-circle-outline'
						size={24}
						onPress={() => onRemoveTrack(index)}
					/>
				</View>
			</GestureDetector>
		)
	},
)

TrackItem.displayName = 'TrackItem'

const EMPTY_QUEUE: OrpheusTrack[] = []

interface PlayerQueueModalProps extends TrueSheetProps {
	sheetRef?: RefObject<TrueSheet | null>
}

function PlayerQueueModal({ sheetRef, ...props }: PlayerQueueModalProps) {
	const pureWhiteBackground = useAppStore((s) => s.settings.pureWhiteBackground)
	const [clearing, setClearing] = useState(false)
	const { deferAction, runPendingAction } = useDeferredSheetAction()

	const dismissWithAction = useCallback(
		(action: () => void) => {
			deferAction(action)
			void usePlayerQueueSheetStore.getState().close()
		},
		[deferAction],
	)

	const clearQueue = () => {
		dismissWithAction(() => {
			alert('清空播放队列', '清空播放队列并停止播放？', [
				{ text: '取消' },
				{
					text: '清空',
					onPress: () => {
						setClearing(true)
						void clearPlaybackQueue()
							.catch((error: unknown) =>
								toastAndLogError('清空播放队列失败', error, 'Player.Queue'),
							)
							.finally(() => setClearing(false))
					},
				},
			])
		})
	}

	const currentTrackId = useCurrentTrackIdHook()
	const theme = useTheme()
	const [didInitialScroll, setDidInitialScroll] = useState(false)
	const flatListRef = useRef<LegendListRef>(null)
	const listHeightRef = useRef(0)
	const contentHeightRef = useRef(0)
	const scrollOffsetRef = useRef(0)
	const dragTranslationRef = useRef(0)
	const dragStartTranslationRef = useRef(0)
	const dragOriginRef = useRef(0)
	const dragTouchOffsetRef = useRef(ROW_HEIGHT / 2)
	const scrollDirectionRef = useRef(0)

	const dragRef = useRef<{ from: number; to: number; slot: number } | null>(
		null,
	)

	const [drag, setDrag] = useState<{
		from: number
		to: number
		slot: number
	} | null>(null)

	const ghostY = useSharedValue(0)
	const lineY = useSharedValue(0)

	const ghostStyle = useAnimatedStyle(() => ({
		transform: [{ translateY: ghostY.value }],
	}))

	const lineStyle = useAnimatedStyle(() => ({
		transform: [{ translateY: lineY.value }],
	}))

	const autoScrollRef = useRef<ReturnType<typeof setInterval> | null>(null)

	const stopAutoScroll = useCallback(() => {
		if (autoScrollRef.current !== null) clearInterval(autoScrollRef.current)
		autoScrollRef.current = null
		scrollDirectionRef.current = 0
	}, [])

	useEffect(() => stopAutoScroll, [stopAutoScroll])

	// 弹窗常驻挂载，只在展开期间启用查询；收起时队列变化只标记过期，不读原生队列
	const [queueActive, setQueueActive] = useState(false)
	const { data: queue = EMPTY_QUEUE } = usePlayerQueue(queueActive)
	const hasBilibiliCookie = useAppStore((state) => state.hasBilibiliCookie())
	const { data: personalInformation } = usePersonalInformation()

	const { mutateAsync: batchAddToDefaultFavorite } =
		useBatchAddToDefaultFavorite({ silent: true })

	const [isFavoriting, setIsFavoriting] = useState(false)
	const favoritingRef = useRef(false)
	const { data: youtubeAccount } = useYouTubeAccount()

	const queueBvids = useMemo(
		() =>
			Array.from(
				new Set(
					queue.flatMap((track) => {
						const [source, bvid] = track.id.split('::')

						return source === 'bilibili' && bvid ? [bvid] : []
					}),
				),
			),
		[queue],
	)

	const queueYouTubeTracks = useMemo<YouTubeSongItem[]>(
		() =>
			Platform.OS !== 'android'
				? []
				: queue.flatMap((track) => {
						const [source, videoId] = track.id.split('::')

						return source === 'youtube' && /^[A-Za-z0-9_-]{11}$/.test(videoId)
							? [
									{
										kind: 'song',
										videoId,
										title: track.title?.trim() || videoId,
										artistName: track.artist ?? '',
										artistUrl: '',
										coverUrl: track.artwork ?? null,
										duration: track.duration ?? 0,
									},
								]
							: []
					}),
		[queue],
	)

	const queueRef = useRef(queue)
	useEffect(() => {
		queueRef.current = queue
	}, [queue])
	const { data: shuffleMode } = useShuffleMode()

	const currentIndex = useMemo(() => {
		if (!currentTrackId) return -1

		return queue.findIndex((t) => t.id === currentTrackId)
	}, [currentTrackId, queue])

	// LegendList 按 item 身份缓存行元素（见 Container 的 renderedItemInfo），
	// 切歌不会重建行，所以回调不能闭包 currentTrackId / queue，必须每次读取最新值。
	const switchTrackHandler = useCallback(async (index: number) => {
		if (index === -1) return
		const target = queueRef.current[index]

		if (!target) return

		if (target.id === usePlayerStore.getState().orpheusTrack?.id) return
		await Orpheus.skipTo(index)
	}, [])

	const removeTrackHandler = useCallback(async (index: number) => {
		await Orpheus.removeTrack(index)
	}, [])

	const favoriteQueueHandler = useCallback(async () => {
		if (favoritingRef.current) return
		const hasBilibili = queueBvids.length > 0
		const hasYouTube = queueYouTubeTracks.length > 0
		const bilibiliMid = hasBilibiliCookie ? personalInformation?.mid : undefined

		if (hasBilibili && !hasYouTube && !bilibiliMid) {
			toast.info('请先登录 B 站账号')

			return
		}

		if (hasYouTube && !hasBilibili && !youtubeAccount) {
			toast.info('请先登录 YouTube Music 账号')

			return
		}

		favoritingRef.current = true
		setIsFavoriting(true)
		const summary: string[] = []

		try {
			if (hasBilibili) {
				if (!bilibiliMid) summary.push('已跳过 B 站（未登录）')
				else {
					try {
						const result = await batchAddToDefaultFavorite({
							bvids: queueBvids,
							userMid: bilibiliMid,
						})

						summary.push(
							`B 站「${result.folderTitle}」新增 ${result.successCount}，重复 ${result.alreadyFavoriteCount}，失败 ${result.failedCount}`,
						)
					} catch (error) {
						log.warning('vv.queue.bilibili_favorite_failed', {}, error)
						summary.push('B 站收藏失败')
					}
				}
			}

			if (hasYouTube) {
				if (!youtubeAccount) summary.push('已跳过 YouTube Music（未登录）')
				else {
					const result = await favoriteYouTubeQueueTracks(queueYouTubeTracks, {
						youtubeTagCache,
						getEditableYouTubePlaylists,
						getYouTubePlaylistVideoIds,
						createYouTubePlaylist,
						addSongToYouTubePlaylist,
						likeYouTubeSong,
					})

					const failureReason =
						result.failedCount > 0 && result.failureReasons[0]

					const failures = `失败 ${result.failedCount}${failureReason ? `（${failureReason}）` : ''}`

					summary.push(
						`YTM vocaloid ${result.vocaloidAdded}，anime ${result.animeAdded}，喜欢 ${result.likedAdded}，已存在/跳过 ${result.duplicateCount}，${failures}`,
					)
				}
			}

			await Promise.all([
				queryClient.invalidateQueries({ queryKey: favoriteListQueryKeys.all }),
				queryClient.invalidateQueries({ queryKey: youtubeCloudKey }),
			])
			toast.info('队列收藏完成', { description: summary.join('；') })
		} finally {
			favoritingRef.current = false
			setIsFavoriting(false)
		}
	}, [
		queueBvids,
		queueYouTubeTracks,
		hasBilibiliCookie,
		personalInformation,
		youtubeAccount,
		batchAddToDefaultFavorite,
	])

	const updateDropTarget = useCallback(
		(translationY: number) => {
			const active = dragRef.current

			if (!active) return

			const ghostTop =
				dragOriginRef.current + translationY - dragStartTranslationRef.current

			ghostY.set(ghostTop)

			const slot = Math.max(
				0,
				Math.min(
					queueRef.current.length,
					Math.round(
						(ghostTop + dragTouchOffsetRef.current + scrollOffsetRef.current) /
							ROW_HEIGHT,
					),
				),
			)

			lineY.set(slot * ROW_HEIGHT - scrollOffsetRef.current - 1)
			const to = slot > active.from ? slot - 1 : slot

			if (slot !== active.slot) {
				dragRef.current = { ...active, to, slot }
				setDrag(dragRef.current)
			}
		},
		[ghostY, lineY],
	)

	const updateDrag = useCallback(
		(translationY: number) => {
			if (!dragRef.current) return
			dragTranslationRef.current = translationY
			updateDropTarget(translationY)

			const localY =
				dragOriginRef.current +
				translationY -
				dragStartTranslationRef.current +
				dragTouchOffsetRef.current

			const direction =
				localY < EDGE_ZONE
					? -1
					: localY > listHeightRef.current - EDGE_ZONE
						? 1
						: 0

			if (direction === scrollDirectionRef.current) return
			stopAutoScroll()

			if (direction !== 0) {
				scrollDirectionRef.current = direction
				autoScrollRef.current = setInterval(() => {
					const maxOffset = Math.max(
						0,
						contentHeightRef.current - listHeightRef.current,
					)

					const next = Math.max(
						0,
						Math.min(
							maxOffset,
							scrollOffsetRef.current + direction * SCROLL_STEP,
						),
					)

					if (next === scrollOffsetRef.current) return
					void flatListRef.current?.scrollToOffset({
						offset: next,
						animated: false,
					})
					scrollOffsetRef.current = next
					updateDropTarget(dragTranslationRef.current)
				}, 16)
			}
		},
		[stopAutoScroll, updateDropTarget],
	)

	const startDrag = useCallback(
		(index: number, translationY: number, touchY: number) => {
			if (dragRef.current || queueRef.current.length < 2) return
			const touchOffset = Math.max(0, Math.min(ROW_HEIGHT, touchY))
			const slot = index + (touchOffset >= ROW_HEIGHT / 2 ? 1 : 0)
			const next = { from: index, to: index, slot }
			dragRef.current = next
			setDrag(next)
			dragStartTranslationRef.current = translationY
			dragTranslationRef.current = translationY
			dragTouchOffsetRef.current = touchOffset
			dragOriginRef.current = index * ROW_HEIGHT - scrollOffsetRef.current
			ghostY.set(dragOriginRef.current)
			lineY.set(slot * ROW_HEIGHT - scrollOffsetRef.current - 1)
			void Haptics.performHaptics(Haptics.AndroidHaptics.Long_Press)
		},
		[ghostY, lineY],
	)

	const endDrag = useCallback(() => {
		stopAutoScroll()
		const active = dragRef.current
		dragRef.current = null
		setDrag(null)

		if (active && active.from !== active.to) {
			void Orpheus.moveTrack(active.from, active.to).catch((error: unknown) =>
				toastAndLogError('调整播放队列失败', error, 'Player.Queue'),
			)
		}
	}, [stopAutoScroll])

	const reverseRemainingQueueHandler = useCallback(async () => {
		void Haptics.performHaptics(Haptics.AndroidHaptics.Confirm)
		await Orpheus.reverseRemainingQueue()
	}, [])

	// Tapping a single track queues another copy of it, and LegendList draws one row per key.
	const rowKeys = useMemo(() => {
		const copies = new Map<string, number>()

		return queue.map(({ id }) => {
			const copy = (copies.get(id) ?? 0) + 1
			copies.set(id, copy)

			return copy === 1 ? id : `${id}#${copy}`
		})
	}, [queue])

	const keyExtractor = useCallback(
		(item: OrpheusTrack, index: number) => rowKeys[index] ?? item.id,
		[rowKeys],
	)

	const renderItem = useCallback(
		({ item, index }: { item: OrpheusTrack; index: number }) => (
			<TrackItem
				track={item}
				onSwitchTrack={switchTrackHandler}
				onRemoveTrack={removeTrackHandler}
				index={index}
				onDragStart={startDrag}
				onDragUpdate={updateDrag}
				onDragEnd={endDrag}
				isDragging={drag?.from === index}
			/>
		),
		[
			switchTrackHandler,
			removeTrackHandler,
			startDrag,
			updateDrag,
			endDrag,
			drag,
		],
	)

	const scrollToCurrent = useCallback(() => {
		if (currentIndex === -1 || !queue.length || didInitialScroll) return
		void flatListRef.current?.scrollToIndex({
			animated: false,
			index: currentIndex,
			viewPosition: 0.5,
		})
		setDidInitialScroll(true)
	}, [currentIndex, queue.length, didInitialScroll])

	const saveQueueToPlaylistHandler = useCallback(() => {
		if (queue.length === 0) return
		dismissWithAction(() =>
			useModalStore.getState().open('SaveQueueToPlaylist', {
				tracks: [...queue],
			}),
		)
	}, [queue, dismissWithAction])

	const menuActions = useMenuActions([
		{
			title: '反序剩余歌曲',
			image: REVERSE_QUEUE_ICON,
			onPress: () => {
				void reverseRemainingQueueHandler()
			},
			attributes: {
				disabled:
					queue.length === 0 || currentIndex === -1 || shuffleMode !== false,
			},
		},
		{
			title: isFavoriting ? '正在收藏' : '收藏队列歌曲',
			image: Icon.select({
				ios: 'star',
				android: import('@expo/material-symbols/star.xml'),
			}),
			onPress: favoriteQueueHandler,
			attributes: {
				disabled:
					isFavoriting ||
					(queueBvids.length === 0 && queueYouTubeTracks.length === 0),
			},
		},
		{
			title: '保存为播放列表',
			image: SAVE_QUEUE_ICON,
			onPress: saveQueueToPlaylistHandler,
			attributes: { disabled: queue.length === 0 },
		},
		{
			title: '清空播放队列',
			image: CLEAR_QUEUE_ICON,
			onPress: clearQueue,
			attributes: { disabled: clearing || queue.length === 0 },
		},
	])

	return (
		<TrueSheet
			name='playerQueueModal'
			ref={sheetRef}
			detents={[0.75, 1]}
			cornerRadius={24}
			backgroundColor={theme.colors.elevation.level1}
			dimOpacity={pureWhiteBackground ? 0 : undefined}
			style={{ flex: 1 }}
			scrollableRef={flatListRef}
			onMount={scrollToCurrent}
			onWillPresent={() => {
				setQueueActive(true)
			}}
			onDidPresent={() => {
				usePlayerQueueSheetStore.getState().setOpen(true)
			}}
			onDidDismiss={() => {
				stopAutoScroll()
				dragRef.current = null
				setDrag(null)
				usePlayerQueueSheetStore.getState().setOpen(false)
				setQueueActive(false)
				setDidInitialScroll(false)
				runPendingAction()
			}}
			{...props}
		>
			<TvFocusScope style={{ flex: 1 }}>
				<GestureHandlerRootView style={{ flex: 1 }}>
					<View
						style={{
							flex: 1,
						}}
					>
						<View
							style={{
								flexDirection: 'row',
								justifyContent: 'space-between',
								alignItems: 'center',
								paddingHorizontal: 16,
								paddingTop: 16,
								borderBottomWidth: 1,
								borderBottomColor: theme.colors.elevation.level2,
							}}
						>
							<Text variant='titleMedium'>播放队列 ({queue.length})</Text>
							<View style={{ flexDirection: 'row', alignItems: 'center' }}>
								<MenuView {...menuActions}>
									<IconButton
										icon='dots-vertical'
										disabled={clearing}
										loading={clearing}
										testID='player-queue-menu'
									/>
								</MenuView>
							</View>
						</View>
						<View
							style={{ flex: 1, minHeight: 2, overflow: 'hidden' }}
							onLayout={(event) => {
								listHeightRef.current = event.nativeEvent.layout.height
							}}
						>
							<LegendList
								ref={flatListRef}
								data={queue}
								renderItem={renderItem}
								keyExtractor={keyExtractor}
								recycleItems
								// 行元素只在 item/extraData 变化时重建，isDragging 这类行内 props 得靠它刷新
								extraData={drag?.from ?? -1}
								showsVerticalScrollIndicator={false}
								nestedScrollEnabled
								scrollEnabled={drag === null}
								onScroll={(event) => {
									scrollOffsetRef.current = event.nativeEvent.contentOffset.y

									if (dragRef.current)
										updateDropTarget(dragTranslationRef.current)
								}}
								onContentSizeChange={(_width, height) => {
									contentHeightRef.current = height
								}}
							/>
							{drag && (
								<Animated.View
									pointerEvents='none'
									style={[
										{
											position: 'absolute',
											left: 16,
											right: 16,
											top: 0,
											height: 3,
											borderRadius: 2,
											backgroundColor: theme.colors.primary,
											zIndex: 1,
										},
										lineStyle,
									]}
								/>
							)}
							{drag && queue[drag.from] && (
								<Animated.View
									pointerEvents='none'
									style={[
										{
											position: 'absolute',
											left: 0,
											right: 0,
											top: 0,
											height: ROW_HEIGHT,
											justifyContent: 'center',
											paddingHorizontal: 16,
											backgroundColor: Color(theme.colors.elevation.level5)
												.alpha(0.82)
												.rgb()
												.string(),
											elevation: 8,
											zIndex: 2,
										},
										ghostStyle,
									]}
								>
									<Text
										variant='bodyMedium'
										numberOfLines={1}
									>
										{queue[drag.from].title}
									</Text>
									<Text
										variant='bodySmall'
										numberOfLines={1}
									>
										{queue[drag.from].artist ?? '未知作者'}
									</Text>
								</Animated.View>
							)}
						</View>
					</View>
				</GestureHandlerRootView>
			</TvFocusScope>
		</TrueSheet>
	)
}

export default PlayerQueueModal
