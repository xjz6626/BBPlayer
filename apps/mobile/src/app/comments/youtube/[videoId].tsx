import { useLocalSearchParams, useRouter, useFocusEffect } from 'expo-router'
import { useCallback, useState } from 'react'
import { BackHandler, StyleSheet, View } from 'react-native'
import { Appbar, Text, useTheme } from 'react-native-paper'

import {
	YouTubeCommentsList,
	YouTubeCommentRepliesList,
} from '@/features/comments/components/YouTubeCommentsList'
import type { YouTubeCommentItem } from '@/features/youtube/youtubeComments'

export default function YouTubeCommentsPage() {
	const { videoId } = useLocalSearchParams<{ videoId: string }>()

	return (
		<YouTubeCommentsScreen
			key={videoId}
			videoId={videoId}
		/>
	)
}

function YouTubeCommentsScreen({ videoId }: { videoId: string }) {
	const router = useRouter()
	const { colors } = useTheme()

	const [reply, setReply] = useState<{
		continuation: string
		rootComment: YouTubeCommentItem
	} | null>(null)

	const back = () => (reply ? setReply(null) : router.back())
	useFocusEffect(
		useCallback(() => {
			const listener = BackHandler.addEventListener('hardwareBackPress', () => {
				if (!reply) return false
				setReply(null)

				return true
			})

			return () => listener.remove()
		}, [reply]),
	)

	return (
		<View style={[styles.fill, { backgroundColor: colors.background }]}>
			<Appbar.Header elevated>
				<Appbar.BackAction onPress={back} />
				<Appbar.Content title={reply ? '评论回复' : '评论区'} />
			</Appbar.Header>
			{/^[A-Za-z0-9_-]{11}$/.test(videoId) ? (
				<>
					<View style={[styles.fill, reply && styles.hidden]}>
						<YouTubeCommentsList
							videoId={videoId}
							onReplyPress={(item) => {
								if (item.replyContinuation)
									setReply({
										continuation: item.replyContinuation,
										rootComment: item,
									})
							}}
						/>
					</View>
					{reply && <YouTubeCommentRepliesList {...reply} />}
				</>
			) : (
				<Text>参数错误</Text>
			)}
		</View>
	)
}

const styles = StyleSheet.create({
	fill: { flex: 1 },
	hidden: { display: 'none' },
})
