import { LegendList } from '@legendapp/list/react-native'
import { useMemo } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { Avatar, Divider, Icon, Text, useTheme } from 'react-native-paper'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import Button from '@/components/common/Button'
import ThemedRefreshControl from '@/components/theme/ThemedRefreshControl'
import {
	getYouTubeComments,
	getYouTubeCommentReplies,
} from '@/features/youtube/api'
import type { YouTubeCommentItem } from '@/features/youtube/youtubeComments'
import { useTracedInfiniteQuery } from '@/hooks/utils/useTracedQuery'
import type { ListRenderItemInfoWithExtraData } from '@/types/legendlist'

type ReplyPress = (item: YouTubeCommentItem) => void

function Comment({
	item,
	onReplyPress,
}: {
	item: YouTubeCommentItem
	onReplyPress?: ReplyPress
}) {
	const { colors } = useTheme()

	return (
		<View style={styles.comment}>
			{item.authorAvatarUrl ? (
				<Avatar.Image
					size={36}
					source={{ uri: item.authorAvatarUrl }}
				/>
			) : (
				<Avatar.Icon
					size={36}
					icon='account'
				/>
			)}
			<View style={styles.content}>
				<Text
					variant='labelLarge'
					style={{ color: colors.secondary }}
				>
					{item.authorName}
				</Text>
				<Text
					variant='bodySmall'
					style={{ color: colors.onSurfaceVariant }}
				>
					{item.publishedTimeText}
				</Text>
				{item.isPinned && (
					<Text
						variant='labelSmall'
						style={{ color: colors.primary }}
					>
						置顶
					</Text>
				)}
				<Text
					selectable
					style={styles.message}
				>
					{item.content}
				</Text>
				<View style={styles.actions}>
					<Icon
						source='thumb-up-outline'
						size={16}
						color={colors.onSurfaceVariant}
					/>
					<Text variant='bodySmall'>{item.likeCountText || '0'}</Text>
					{item.isHearted && (
						<Icon
							source='heart'
							size={16}
							color={colors.primary}
						/>
					)}
				</View>
				{item.replyContinuation && onReplyPress && (
					<Button
						testID={`youtube-comment-replies-${item.id}`}
						onPress={() => onReplyPress(item)}
					>
						{item.replyCountText
							? `查看 ${item.replyCountText} 条回复`
							: '查看回复'}
					</Button>
				)}
			</View>
		</View>
	)
}

const renderComment = ({
	item,
	extraData,
}: ListRenderItemInfoWithExtraData<
	YouTubeCommentItem,
	{ onReplyPress?: ReplyPress }
>) => (
	<Comment
		item={item}
		onReplyPress={extraData?.onReplyPress}
	/>
)

const keyExtractor = (item: YouTubeCommentItem) => item.id
const separator = () => <Divider />

const firstPage = (): string | null => null

function useCommentsQuery(videoId: string, continuation?: string) {
	return useTracedInfiniteQuery({
		span: {
			name: continuation ? 'youtube.comment.replies' : 'youtube.comment.list',
		},
		queryKey: continuation
			? ['youtube', 'comments', 'replies', continuation]
			: ['youtube', 'comments', videoId],
		queryFn: async ({ pageParam, signal }) => {
			const page = continuation
				? await getYouTubeCommentReplies(pageParam ?? continuation)
				: await getYouTubeComments(videoId, pageParam)

			signal.throwIfAborted()

			return page
		},
		initialPageParam: firstPage(),
		getNextPageParam: (page, _pages, _param, params) =>
			page.nextContinuation && !params.includes(page.nextContinuation)
				? page.nextContinuation
				: undefined,
		enabled: Platform.OS === 'android',
		staleTime: 2 * 60 * 1000,
		retry: 1,
	})
}

function CommentsContent({
	query,
	rootComment,
	onReplyPress,
}: {
	query: ReturnType<typeof useCommentsQuery>
	rootComment?: YouTubeCommentItem
	onReplyPress?: ReplyPress
}) {
	const extraData = useMemo(() => ({ onReplyPress }), [onReplyPress])

	const comments = useMemo(
		() => [
			...new Map(
				query.data?.pages
					.flatMap((page) => page.items)
					.map((item) => [item.id, item]) ?? [],
			).values(),
		],
		[query.data],
	)

	if (query.isPending)
		return (
			<View style={styles.center}>
				<ActivityIndicator size='large' />
			</View>
		)

	if (query.isError && !query.data)
		return (
			<View style={styles.center}>
				<Text>评论加载失败</Text>
				<Button onPress={() => void query.refetch()}>重试</Button>
			</View>
		)

	return (
		<LegendList
			testID={
				rootComment ? 'youtube-comment-replies-list' : 'youtube-comments-list'
			}
			style={styles.content}
			data={comments}
			extraData={extraData}
			renderItem={renderComment}
			keyExtractor={keyExtractor}
			recycleItems
			ItemSeparatorComponent={separator}
			ListHeaderComponent={
				rootComment ? (
					<>
						<Comment item={rootComment} />
						<Divider />
					</>
				) : null
			}
			ListEmptyComponent={
				<Text style={styles.empty}>
					{rootComment ? '暂无回复' : '暂无评论'}
				</Text>
			}
			refreshControl={
				<ThemedRefreshControl
					refreshing={query.isRefetching && !query.isFetchingNextPage}
					onRefresh={() => void query.refetch()}
				/>
			}
			onEndReached={() => {
				if (
					query.hasNextPage &&
					!query.isFetchingNextPage &&
					!query.isFetchNextPageError
				)
					void query.fetchNextPage()
			}}
			onEndReachedThreshold={0.5}
			ListFooterComponent={
				query.isFetchingNextPage ? (
					<ActivityIndicator style={styles.empty} />
				) : query.isFetchNextPageError ? (
					<Button onPress={() => void query.fetchNextPage()}>
						重试加载更多
					</Button>
				) : null
			}
			contentContainerStyle={{ paddingBottom: 24 }}
		/>
	)
}

export function YouTubeCommentsList({
	videoId,
	onReplyPress,
}: {
	videoId: string
	onReplyPress?: ReplyPress
}) {
	const query = useCommentsQuery(videoId)

	return (
		<CommentsContent
			query={query}
			onReplyPress={onReplyPress}
		/>
	)
}

export function YouTubeCommentRepliesList({
	continuation,
	rootComment,
}: {
	continuation: string
	rootComment: YouTubeCommentItem
}) {
	const query = useCommentsQuery('', continuation)

	return (
		<CommentsContent
			query={query}
			rootComment={rootComment}
		/>
	)
}

const styles = StyleSheet.create({
	comment: { flexDirection: 'row', padding: 16, gap: 12 },
	content: { flex: 1 },
	message: { marginVertical: 8, lineHeight: 22 },
	actions: { flexDirection: 'row', alignItems: 'center', gap: 6 },
	center: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 12 },
	empty: { textAlign: 'center', padding: 24 },
})
