import { Orpheus } from '@bbplayer/orpheus'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import * as Linking from 'expo-linking'
import { useRef, useState } from 'react'
import { Button, Dialog, Portal, Text } from 'react-native-paper'

import { useTracedQuery } from '@/hooks/utils/useTracedQuery'
import { queryClient } from '@/lib/config/queryClient'
import toast from '@/utils/toast'

import { clearYouTubeCloudQueries } from './accountCache'
import { getYouTubeAccount, youtubeAccountKey, youtubeCloudKey } from './api'

export function useYouTubeAccount() {
	return useTracedQuery({
		span: { name: 'youtube.account.local_profile' },
		queryKey: youtubeAccountKey,
		queryFn: getYouTubeAccount,
		staleTime: Infinity,
		retry: false,
		meta: { silent: true },
	})
}

export function YouTubeAccountDialog({
	visible,
	onDismiss,
}: {
	visible: boolean
	onDismiss: () => void
}) {
	const { data: account } = useYouTubeAccount()
	const busy = useRef(false)
	const [working, setWorking] = useState(false)
	const [error, setError] = useState('')

	const changeAccount = async (
		operation: 'login' | 'refresh' | 'import' | 'logout',
	) => {
		if (busy.current) return
		busy.current = true
		setWorking(true)
		setError('')

		try {
			if (operation === 'login') {
				if (!(await Orpheus.loginYouTubeMusic())) return
			} else if (operation === 'refresh') {
				if (!(await Orpheus.refreshYouTubeMusicSession())) return
			} else if (operation === 'import') {
				const selection = await DocumentPicker.getDocumentAsync({
					type: ['application/json', 'text/plain'],
					copyToCacheDirectory: true,
				})

				if (selection.canceled) return
				const file = new File(selection.assets[0].uri)

				try {
					if ((selection.assets[0].size ?? file.size) > 100_000)
						throw new Error('会话文件过大，请选择浏览器导出的登录会话 JSON')
					await Orpheus.importYouTubeMusicSessionJson(await file.text())
				} finally {
					file.delete()
				}
			} else {
				await Orpheus.logoutYouTubeMusic()
			}

			await clearYouTubeCloudQueries(queryClient)
			await queryClient.invalidateQueries({ queryKey: youtubeAccountKey })
			await queryClient.resetQueries({ queryKey: youtubeCloudKey })
			toast.success(
				operation === 'logout'
					? '已退出 YouTube Music'
					: 'YouTube Music 账号已连接',
			)
			onDismiss()
		} catch {
			setError(
				'连接失败，请检查网络和登录状态。浏览器会话导入需要包含有效登录信息的 JSON 文件。',
			)
		} finally {
			busy.current = false
			setWorking(false)
		}
	}

	return (
		<Portal>
			<Dialog
				visible={visible}
				onDismiss={working ? undefined : onDismiss}
			>
				<Dialog.Title>YouTube Music 账号</Dialog.Title>
				<Dialog.Content>
					<Text variant='titleMedium'>{account?.name ?? '尚未登录'}</Text>
					{account?.handle ? <Text>{account.handle}</Text> : null}
					<Text>
						登录后可读取个人推荐、关注动态与收藏，也能将歌曲和歌单收藏到 YouTube
						Music。账号会话仅保存在本机，退出后清除。
					</Text>
					{error ? <Text accessibilityRole='alert'>{error}</Text> : null}
				</Dialog.Content>
				<Dialog.Actions
					style={{ flexDirection: 'column', alignItems: 'stretch' }}
				>
					<Button
						testID='youtube-account-login'
						loading={working}
						disabled={working}
						onPress={() => void changeAccount('login')}
					>
						{account ? '切换 Google 账号 / 频道' : '使用 Google 登录'}
					</Button>
					{account ? (
						<Button
							testID='youtube-account-refresh'
							disabled={working}
							onPress={() => void changeAccount('refresh')}
						>
							刷新会话
						</Button>
					) : null}
					<Button
						disabled={working}
						onPress={() => void changeAccount('import')}
					>
						导入浏览器会话
					</Button>
					<Button
						disabled={working}
						onPress={() =>
							void Linking.openURL(
								'https://ytmusicapi.readthedocs.io/en/stable/setup/browser.html',
							)
						}
					>
						浏览器登录导入说明
					</Button>
					{account ? (
						<Button
							testID='youtube-account-logout'
							disabled={working}
							onPress={() => void changeAccount('logout')}
						>
							退出账号
						</Button>
					) : null}
					<Button
						disabled={working}
						onPress={onDismiss}
					>
						关闭
					</Button>
				</Dialog.Actions>
			</Dialog>
		</Portal>
	)
}
