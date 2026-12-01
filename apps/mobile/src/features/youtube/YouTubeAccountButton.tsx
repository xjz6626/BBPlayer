import { Image } from 'expo-image'
import { useState } from 'react'
import { Platform, StyleSheet, View } from 'react-native'
import { IconButton, TouchableRipple } from 'react-native-paper'

import { useYouTubeAccount, YouTubeAccountDialog } from './YouTubeAccountDialog'

export function YouTubeAccountButton() {
	const { data: account } = useYouTubeAccount()
	const [visible, setVisible] = useState(false)

	if (Platform.OS !== 'android') return null

	return (
		<View>
			{account?.avatarUrl ? (
				<TouchableRipple
					accessibilityRole='button'
					accessibilityLabel={`YouTube Music 账号：${account.name}`}
					testID='youtube-account'
					onPress={() => setVisible(true)}
					style={styles.avatar}
					borderless
				>
					<Image
						source={account.avatarUrl}
						style={styles.avatar}
					/>
				</TouchableRipple>
			) : (
				<IconButton
					icon='youtube'
					accessibilityLabel='YouTube Music 账号'
					testID='youtube-account'
					onPress={() => setVisible(true)}
				/>
			)}
			<YouTubeAccountDialog
				visible={visible}
				onDismiss={() => setVisible(false)}
			/>
		</View>
	)
}

const styles = StyleSheet.create({
	avatar: { width: 40, height: 40, borderRadius: 20, overflow: 'hidden' },
})
