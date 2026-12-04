import { useQueryClient } from '@tanstack/react-query'
import { Image } from 'expo-image'
import { useRouter } from 'expo-router'
import { memo, useState } from 'react'
import { StyleSheet, View } from 'react-native'
import {
	Avatar,
	Button,
	Card,
	Chip,
	Text,
	TouchableRipple,
	useTheme,
} from 'react-native-paper'

import DynamicFeedItem from '@/features/dynamic/DynamicFeedItem'
import { TrackMenuButton } from '@/features/playlist/remote/components/TrackMenuButton'
import { SingerTagBadges } from '@/features/vv/components/SingerTagBadges'
import { SourceBadge } from '@/features/vv/components/SourceBadge'
import type { UnifiedDynamicEntry } from '@/features/vv/dynamicFeed'
import { toUnifiedYouTubeTrack } from '@/features/vv/types'
import type { useUnifiedTrackActions } from '@/features/vv/useUnifiedTrackActions'
import {
	browseYouTubeMusic,
	saveYouTubeCollection,
	youtubeCloudKey,
} from '@/features/youtube/api'
import { useTracedMutation } from '@/hooks/utils/useTracedQuery'
import type { AppSkin } from '@/lib/theme/types'
import { toastAndLogError } from '@/utils/error-handling'
import { resolveCoverImageUrl } from '@/utils/imageUrl'
import { formatDurationToHHMMSS } from '@/utils/time'

type DynamicActions = ReturnType<typeof useUnifiedTrackActions>

interface UnifiedDynamicCardProps {
	entry: UnifiedDynamicEntry
	actions: DynamicActions
	skin: AppSkin | null
}

function DynamicBadges({ entry }: { entry: UnifiedDynamicEntry }) {
	return (
		<View style={styles.badges}>
			<SourceBadge source={entry.source} />
			{entry.source === 'youtube' && entry.track && (
				<SingerTagBadges
					eager='visible'
					videoId={entry.track.youtubeSong?.videoId}
					song={entry.track.youtubeSong}
					title={entry.track.title}
					artistName={entry.authorName}
					maxTags={2}
				/>
			)}
			{entry.badges.map((badge) => (
				<Chip
					key={badge}
					compact
					textStyle={styles.badgeText}
					style={styles.chip}
				>
					{badge}
				</Chip>
			))}
		</View>
	)
}

function YouTubeDynamicCard({
	entry,
	actions,
}: Omit<UnifiedDynamicCardProps, 'skin'>) {
	const { colors } = useTheme()
	const router = useRouter()
	const queryClient = useQueryClient()
	const [collectionLiked, setCollectionLiked] = useState(false)
	const track = entry.track
	const collection = entry.collection
	const title = track?.title ?? collection?.title ?? ''
	const coverUrl = resolveCoverImageUrl(track?.coverUrl ?? collection?.coverUrl)
	const liked = track ? actions.isRemoteFavorite(track) : collectionLiked

	const openCollection = () => {
		if (collection)
			router.push({
				pathname: '/youtube-music',
				params: {
					kind: collection.kind,
					browseId: collection.browseId,
					params: collection.params,
					title: collection.title,
				},
			})
	}

	const openArtist = () => {
		if (entry.authorId.startsWith('UC')) {
			router.push({
				pathname: '/youtube-music',
				params: {
					kind: 'artist',
					browseId: entry.authorId,
					title: entry.authorName,
				},
			})
		} else {
			router.push({
				pathname: '/playlist/remote/search-result/global/[query]',
				params: { query: entry.authorName },
			})
		}
	}

	const mutation = useTracedMutation({
		span: { name: 'vv.dynamic.youtube_action' },
		mutationFn: async (action: 'favorite' | 'play' | 'radio') => {
			if (action === 'favorite') {
				if (track) await actions.toggleRemoteFavorite(track)
				else if (collection) {
					await saveYouTubeCollection(collection, !collectionLiked)
					setCollectionLiked(!collectionLiked)
					await queryClient.invalidateQueries({ queryKey: youtubeCloudKey })
				}

				return
			}

			let playable = track

			if (!playable && collection) {
				const page = await browseYouTubeMusic(
					collection.browseId,
					null,
					collection.params,
				)

				const song = page.items.find((item) => item.kind === 'song')

				if (song?.kind === 'song') playable = toUnifiedYouTubeTrack(song)
			}

			if (!playable) throw new Error('暂时没有可播放的曲目，请打开专辑查看')

			if (action === 'radio') await actions.startRadio(playable)
			else await actions.playNow(playable)
		},
		onError: (error) => toastAndLogError('动态操作失败', error, 'VV.Dynamic'),
	})

	const menuItems = track
		? [
				...actions.buildMenuItems(track),
				{
					title: '查看评论',
					onPress: () => {
						if (track.youtubeSong)
							router.push({
								pathname: '/comments/youtube/[videoId]',
								params: { videoId: track.youtubeSong.videoId },
							})
					},
				},
			]
		: [
				{ title: '立即播放', onPress: () => mutation.mutate('play') },
				{
					title: liked ? '取消收藏' : '收藏到 YouTube Music',
					onPress: () => mutation.mutate('favorite'),
				},
				{ title: '开启相似漫游', onPress: () => mutation.mutate('radio') },
				{ title: '查看专辑或歌单', onPress: openCollection },
				{ title: '查看作者', onPress: openArtist },
			]

	return (
		<Card
			mode='contained'
			style={[styles.card, { backgroundColor: colors.surfaceVariant }]}
		>
			<Card.Content style={styles.content}>
				<View style={styles.header}>
					<TouchableRipple
						onPress={openArtist}
						style={styles.authorButton}
						accessibilityRole='button'
						accessibilityLabel={`查看歌手 ${entry.authorName}`}
					>
						<View style={styles.author}>
							{entry.authorAvatarUrl ? (
								<Avatar.Image
									size={42}
									source={{ uri: entry.authorAvatarUrl }}
								/>
							) : (
								<Avatar.Text
									size={42}
									label={entry.authorName.slice(0, 1)}
								/>
							)}
							<View style={styles.authorText}>
								<Text
									variant='titleSmall'
									numberOfLines={1}
								>
									{entry.authorName}
								</Text>
								<Text
									variant='bodySmall'
									style={{ color: colors.onSurfaceVariant }}
								>
									{entry.timeDisplay} · {entry.actionText}
								</Text>
							</View>
						</View>
					</TouchableRipple>
					<TrackMenuButton
						menuItems={menuItems}
						accessibilityLabel={`${title}的更多操作`}
					/>
				</View>
				<View
					style={entry.mediaKind === 'mv' ? styles.videoMedia : styles.media}
				>
					<TouchableRipple
						onPress={() =>
							collection ? openCollection() : mutation.mutate('play')
						}
						style={[
							styles.coverButton,
							entry.mediaKind === 'mv' ? styles.video : styles.square,
						]}
						accessibilityRole='button'
						accessibilityLabel={`${collection ? '查看' : '播放'} ${title}`}
					>
						<View style={[styles.cover, { backgroundColor: colors.surface }]}>
							{coverUrl ? (
								<Image
									source={coverUrl}
									style={styles.cover}
									contentFit='cover'
								/>
							) : (
								<View style={styles.placeholder}>
									<Text variant='headlineLarge'>♫</Text>
								</View>
							)}
							{track && track.duration > 0 ? (
								<View style={styles.duration}>
									<Text
										variant='labelSmall'
										style={styles.durationText}
									>
										{formatDurationToHHMMSS(track.duration)}
									</Text>
								</View>
							) : null}
						</View>
					</TouchableRipple>
					<View
						style={
							entry.mediaKind === 'mv' ? styles.videoText : styles.mediaText
						}
					>
						<Text
							variant='titleMedium'
							numberOfLines={2}
						>
							{title}
						</Text>
						{entry.textContent ? (
							<Text
								variant='bodySmall'
								numberOfLines={2}
								style={{ color: colors.onSurfaceVariant }}
							>
								{entry.textContent}
							</Text>
						) : null}
						{entry.viewCountText ? (
							<Text
								variant='labelSmall'
								numberOfLines={1}
								style={{ color: colors.onSurfaceVariant }}
							>
								{entry.viewCountText}
							</Text>
						) : null}
						<DynamicBadges entry={entry} />
					</View>
				</View>
			</Card.Content>
			<View style={styles.actions}>
				<Button
					compact
					mode='text'
					icon={liked ? 'heart' : 'heart-outline'}
					textColor={liked ? colors.error : colors.primary}
					disabled={mutation.isPending || actions.isPending}
					onPress={() => mutation.mutate('favorite')}
					accessibilityLabel={liked ? '取消喜欢' : '喜欢'}
				>
					{liked ? '已喜欢' : '喜欢'}
				</Button>
				<Button
					compact
					mode='text'
					icon={collection ? 'album' : 'account-music-outline'}
					onPress={collection ? openCollection : openArtist}
				>
					{collection
						? collection.kind === 'playlist'
							? '歌单'
							: '专辑'
						: '歌手'}
				</Button>
				<Button
					compact
					mode='text'
					icon='radio-tower'
					disabled={mutation.isPending || actions.isPending}
					onPress={() => mutation.mutate('radio')}
				>
					漫游
				</Button>
				<Button
					compact
					mode='contained'
					icon='play'
					disabled={mutation.isPending || actions.isPending}
					onPress={() => mutation.mutate('play')}
				>
					播放
				</Button>
			</View>
		</Card>
	)
}

export const UnifiedDynamicCard = memo(function UnifiedDynamicCard({
	entry,
	actions,
	skin,
}: UnifiedDynamicCardProps) {
	if (entry.source === 'bilibili' && entry.rawBilibili) {
		const track = entry.track

		return (
			<DynamicFeedItem
				item={entry.rawBilibili}
				skin={skin}
				playTrack={() => {
					if (track) void actions.playNow(track).catch(() => undefined)
				}}
				trackMenuItems={() => (track ? actions.buildMenuItems(track) : [])}
				headerBadges={<DynamicBadges entry={entry} />}
			/>
		)
	}

	return (
		<YouTubeDynamicCard
			key={entry.id}
			entry={entry}
			actions={actions}
		/>
	)
})

const styles = StyleSheet.create({
	card: {
		marginHorizontal: 12,
		marginVertical: 6,
		borderRadius: 16,
		overflow: 'hidden',
	},
	content: { paddingTop: 14, gap: 8 },
	header: { flexDirection: 'row', alignItems: 'center' },
	authorButton: { flex: 1, borderRadius: 12 },
	author: {
		flexDirection: 'row',
		alignItems: 'center',
		gap: 10,
		paddingVertical: 2,
	},
	authorText: { flex: 1, gap: 2 },
	badges: {
		flexDirection: 'row',
		alignItems: 'center',
		flexWrap: 'wrap',
		gap: 6,
	},
	chip: { minHeight: 24 },
	badgeText: { fontSize: 11, marginVertical: 0 },
	coverButton: {
		borderRadius: 12,
		overflow: 'hidden',
		flexShrink: 0,
	},
	media: { flexDirection: 'row', gap: 12, alignItems: 'center' },
	videoMedia: { gap: 8 },
	mediaText: { flex: 1, gap: 4 },
	videoText: { gap: 4 },
	video: { width: '100%', aspectRatio: 16 / 9, maxHeight: 196 },
	square: { width: 108, height: 108 },
	cover: { width: '100%', height: '100%' },
	placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center' },
	duration: {
		position: 'absolute',
		bottom: 6,
		right: 6,
		paddingHorizontal: 6,
		paddingVertical: 2,
		borderRadius: 4,
		backgroundColor: 'rgba(0, 0, 0, 0.72)',
	},
	durationText: { color: 'white' },
	actions: {
		flexDirection: 'row',
		flexWrap: 'wrap',
		justifyContent: 'space-between',
		padding: 8,
	},
})
