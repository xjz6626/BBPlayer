import type {
	BackupRestoreMode,
	BackupRestoreSummary,
	WebDavConfig,
} from '@shared/ipc'
import {
	queryOptions,
	useMutation,
	useQuery,
	useQueryClient,
} from '@tanstack/react-query'
import { Download, Upload } from 'lucide-react'
import { useState } from 'react'

import { ConfirmAction } from '@/components/ConfirmAction'
import { FeedStatus, Spinner } from '@/components/Controls'
import { settingsQuery } from '@/hooks/useDesktopData'
import { localPlaylistsQuery } from '@/hooks/useLibraryData'
import { resumePositionsQuery, statsKey } from '@/hooks/useListeningData'
import { reportOverlayError } from '@/hooks/useLyricsOverlay'
import { playerStore } from '@/stores/usePlayerStore'
import { formatBytes } from '@/utils/format'

const configQuery = queryOptions({
	queryKey: ['webdav-config'],
	queryFn: () => window.vvplayer.backup.getWebDavConfig(),
})

const filesQuery = queryOptions({
	queryKey: ['webdav-backups'],
	queryFn: () => window.vvplayer.backup.listWebDavBackups(),
})

type BackupAction =
	| { kind: 'export' }
	| { kind: 'local'; mode: BackupRestoreMode }
	| { kind: 'test' }
	| { kind: 'upload' }
	| { kind: 'remote'; remotePath: string; mode: BackupRestoreMode }

const DATE_TIME = new Intl.DateTimeFormat('zh-CN', {
	dateStyle: 'medium',
	timeStyle: 'short',
})

function restoreMessage(summary: BackupRestoreSummary) {
	const tracks = summary.mobileBackup ? `、${summary.tracks ?? 0} 首歌曲` : ''

	return `已恢复 ${summary.playlists} 个歌单${tracks}、${summary.lyricOverrides} 份歌词、${summary.playEvents} 条播放记录、${summary.resumePositions} 个续播进度。Bilibili 账号${summary.bilibiliAccountSynced ? '已同步' : '未同步'}，YouTube Music 账号${summary.youtubeAccountSynced ? '已同步' : '未同步'}`
}

function WebDavForm({ config, busy }: { config: WebDavConfig; busy: boolean }) {
	const queryClient = useQueryClient()
	const [url, setUrl] = useState(config.url)
	const [username, setUsername] = useState(config.username)
	const [password, setPassword] = useState('')
	const [remoteDir, setRemoteDir] = useState(config.remoteDir)

	const save = useMutation({
		mutationFn: () =>
			window.vvplayer.backup.saveWebDavConfig({
				url,
				username,
				remoteDir,
				password: password || undefined,
			}),
		onSuccess: async () => {
			await queryClient.invalidateQueries({ queryKey: configQuery.queryKey })
			await queryClient.invalidateQueries({ queryKey: filesQuery.queryKey })
			setPassword('')
			playerStore.getState().pushToast('WebDAV 配置已保存', 'success')
		},
	})

	return (
		<form
			className='stage-form'
			onSubmit={(event) => {
				event.preventDefault()
				save.mutate()
			}}
		>
			<div className='settings-fields'>
				<label>
					服务器 URL
					<input
						className='stage-input'
						type='url'
						value={url}
						placeholder='https://dav.example.com/'
						onChange={(event) => setUrl(event.currentTarget.value)}
					/>
				</label>
				<label>
					用户名
					<input
						className='stage-input'
						value={username}
						onChange={(event) => setUsername(event.currentTarget.value)}
					/>
				</label>
				<label>
					密码
					<input
						className='stage-input'
						type='password'
						autoComplete='new-password'
						value={password}
						placeholder={config.hasPassword ? '已保存，留空保留' : ''}
						onChange={(event) => setPassword(event.currentTarget.value)}
					/>
				</label>
				<label>
					远程目录
					<input
						className='stage-input'
						value={remoteDir}
						placeholder='/BBPlayer'
						onChange={(event) => setRemoteDir(event.currentTarget.value)}
					/>
				</label>
			</div>
			{save.error && (
				<p
					className='playback-error'
					role='alert'
				>
					{save.error.message}
				</p>
			)}
			<div className='stage-toolbar'>
				<button
					type='submit'
					className='button primary'
					disabled={busy || save.isPending}
				>
					{save.isPending && <Spinner />} 保存配置
				</button>
			</div>
		</form>
	)
}

export function BackupSettings() {
	const queryClient = useQueryClient()
	const config = useQuery(configQuery)
	const files = useQuery({ ...filesQuery, enabled: Boolean(config.data?.url) })

	const [overwrite, setOverwrite] = useState<Extract<
		BackupAction,
		{ mode: BackupRestoreMode }
	> | null>(null)

	const backup = window.vvplayer.backup

	const action = useMutation({
		mutationFn: async (request: BackupAction) => {
			switch (request.kind) {
				case 'export': {
					const result = await backup.exportLocal()

					return result.saved ? '本地备份已导出' : null
				}

				case 'local': {
					const result = await backup.importLocal(request.mode)

					return result.summary ? restoreMessage(result.summary) : null
				}

				case 'test': {
					const result = await backup.testWebDav()

					if (!result.ok) throw new Error(result.message)

					return 'WebDAV 连接成功'
				}

				case 'upload': {
					const { fileName } = await backup.uploadWebDavBackup()

					return '已上传 ' + fileName
				}

				case 'remote': {
					const result = await backup.restoreWebDavBackup(request)

					return result.imported ? restoreMessage(result.summary) : null
				}
			}
		},
		onSuccess: async (message, request) => {
			setOverwrite(null)

			if (!message) return

			if (request.kind === 'upload')
				await queryClient.invalidateQueries({ queryKey: filesQuery.queryKey })

			if (request.kind === 'local' || request.kind === 'remote') {
				void queryClient.invalidateQueries({ queryKey: ['auth'] })

				const restored = await Promise.allSettled([
					queryClient.fetchQuery({ ...settingsQuery, staleTime: 0 }),
					queryClient.invalidateQueries({
						queryKey: localPlaylistsQuery.queryKey,
					}),
					queryClient.invalidateQueries({ queryKey: ['lyrics'] }),
					queryClient.invalidateQueries({ queryKey: statsKey }),
					queryClient.invalidateQueries({
						queryKey: resumePositionsQuery.queryKey,
					}),
					window.vvplayer.overlay.updateConfig({}).catch(reportOverlayError),
				])

				const settings = restored[0]

				if (settings.status === 'fulfilled')
					playerStore.getState().hydrateSettings(settings.value)
			}

			playerStore.getState().pushToast(message, 'success')
		},
	})

	return (
		<section className='stage-card glass'>
			<h2>本地备份（.vvplayer）与 WebDAV 同步</h2>
			<p className='muted'>
				.vvplayer 完整同步歌单、歌曲、播放历史、设置及 Bilibili 和 YouTube Music
				账号，支持本地文件与 WebDAV。兼容导入 .bbplayer 备份。
			</p>
			<div className='stage-toolbar'>
				<button
					type='button'
					className='button'
					disabled={action.isPending}
					onClick={() => action.mutate({ kind: 'export' })}
				>
					<Download /> 导出 .vvplayer
				</button>
				<button
					type='button'
					className='button'
					disabled={action.isPending}
					onClick={() => action.mutate({ kind: 'local', mode: 'merge' })}
				>
					合并导入
				</button>
				<button
					type='button'
					className='button danger'
					disabled={action.isPending}
					onClick={() => {
						action.reset()
						setOverwrite({ kind: 'local', mode: 'overwrite' })
					}}
				>
					覆盖导入
				</button>
			</div>
			<h3>WebDAV</h3>
			<FeedStatus
				busy={config.isPending}
				error={config.error}
				onRetry={() => void config.refetch()}
				empty={false}
				emptyMessage=''
			/>
			{config.data && (
				<WebDavForm
					config={config.data}
					busy={action.isPending}
				/>
			)}
			<div className='stage-toolbar'>
				<button
					type='button'
					className='button'
					disabled={!config.data?.url || action.isPending}
					onClick={() => action.mutate({ kind: 'test' })}
				>
					测试连接
				</button>
				<button
					type='button'
					className='button'
					disabled={!config.data?.url || action.isPending}
					onClick={() => action.mutate({ kind: 'upload' })}
				>
					<Upload /> 立即上传备份
				</button>
			</div>
			{action.isPending && !overwrite && (
				<p
					className='stage-muted'
					role='status'
				>
					<Spinner /> 正在处理
				</p>
			)}
			{action.error && !overwrite && (
				<p
					className='playback-error'
					role='alert'
				>
					{action.error.message}
				</p>
			)}
			{config.data?.url && (
				<>
					<div className='section-heading'>
						<h3>远程备份</h3>
						<button
							type='button'
							className='button'
							disabled={files.isFetching || action.isPending}
							onClick={() => void files.refetch()}
						>
							刷新
						</button>
					</div>
					<FeedStatus
						busy={files.isPending}
						error={files.error}
						onRetry={() => void files.refetch()}
						empty={!files.data?.length}
						emptyMessage='暂无远程备份'
					/>
					<ul className='stage-list remote-backup-list'>
						{files.data?.map(
							({ remotePath, fileName, sizeBytes, lastModified }) => (
								<li key={remotePath}>
									<div className='backup-file'>
										<strong>{fileName}</strong>
										<span>
											{formatBytes(sizeBytes)}
											{lastModified &&
												' · ' + DATE_TIME.format(new Date(lastModified))}
										</span>
									</div>
									<div className='stage-toolbar'>
										<button
											type='button'
											className='button'
											disabled={action.isPending}
											onClick={() =>
												action.mutate({
													kind: 'remote',
													remotePath,
													mode: 'merge',
												})
											}
										>
											合并恢复
										</button>
										<button
											type='button'
											className='button danger'
											disabled={action.isPending}
											onClick={() => {
												action.reset()
												setOverwrite({
													kind: 'remote',
													remotePath,
													mode: 'overwrite',
												})
											}}
										>
											覆盖恢复
										</button>
									</div>
								</li>
							),
						)}
					</ul>
				</>
			)}
			{overwrite && (
				<ConfirmAction
					title='覆盖恢复本地数据'
					pending={action.isPending}
					error={action.error}
					onConfirm={() => action.mutate(overwrite)}
					onClose={() => setOverwrite(null)}
				>
					用备份替换本地设置、歌单、歌词、听歌历史及续播进度？
				</ConfirmAction>
			)}
		</section>
	)
}
