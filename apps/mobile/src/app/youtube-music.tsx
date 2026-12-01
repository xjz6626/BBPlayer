import { useLocalSearchParams, useRouter } from 'expo-router'
import { StyleSheet, View } from 'react-native'
import { Appbar, Text, useTheme } from 'react-native-paper'

import { YouTubeAccountButton } from '@/features/youtube/YouTubeAccountButton'
import { YouTubeMusicContent } from '@/features/youtube/YouTubeMusicContent'
import { useNowPlayingBar } from '@/hooks/ui/useNowPlayingBar'

// A collection detail route, opened from recommendations, the library or search.
export default function YouTubeCollectionPage() {
	useNowPlayingBar()
	const router = useRouter()
	const { colors } = useTheme()

	const params = useLocalSearchParams<{
		browseId?: string
		title?: string
		kind?: string
		params?: string
	}>()

	const kind =
		params.kind === 'artist'
			? 'artist'
			: params.kind === 'album'
				? 'album'
				: 'playlist'

	return (
		<View style={[styles.container, { backgroundColor: colors.background }]}>
			<Appbar.Header elevated>
				<Appbar.BackAction onPress={() => router.back()} />
				<Appbar.Content title={params.title || 'YouTube Music'} />
				<YouTubeAccountButton />
			</Appbar.Header>
			{params.browseId ? (
				<YouTubeMusicContent
					key={`${params.browseId}:${params.params ?? ''}`}
					mode='collection'
					collection={{
						kind,
						browseId: params.browseId,
						title: params.title ?? '',
						params: params.params,
						subtitle: '',
						coverUrl: null,
					}}
				/>
			) : (
				<Text style={styles.message}>请从推荐、音乐库或关注中打开内容</Text>
			)}
		</View>
	)
}

const styles = StyleSheet.create({
	container: { flex: 1 },
	message: { padding: 24 },
})
