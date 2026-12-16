import {
	RADIO_QUEUE_LENGTH_OPTIONS,
	type VVScene,
	type VVSourceFilter,
} from '@bbplayer/vv-core'
import type { DesktopSettings, OverlayState } from '@shared/ipc'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { FolderOpen, Trash2 } from 'lucide-react'
import { useState, type KeyboardEvent } from 'react'

import { ConfirmAction } from '@/components/ConfirmAction'
import { FeedStatus, IconButton } from '@/components/Controls'
import { OverlayControls } from '@/components/OverlayControls'
import { settingsQuery } from '@/hooks/useDesktopData'
import { offlineCacheQuery } from '@/hooks/useOfflineCache'
import { BackupSettings } from '@/pages/settings/BackupSettings'
import { playerStore } from '@/stores/usePlayerStore'
import { formatBytes, SCENE_LABELS, SOURCE_LABELS } from '@/utils/format'
import {
	CUSTOMIZABLE_SHORTCUT_ACTIONS,
	DEFAULT_SHORTCUTS,
	eventToShortcutCombo,
	formatShortcutCombo,
	SHORTCUT_LABELS,
	type CustomizableShortcutAction,
	type ShortcutBindings,
} from '@/utils/shortcuts'
import {
	ACCENT_PRESETS,
	ACCENT_PRESET_IDS,
	THEME_MODES,
} from '@/utils/themePresets'

const SCENES: VVScene[] = ['all', 'vocaloid_cn', 'vocaloid_jp', 'anime']
const SOURCES: VVSourceFilter[] = ['all', 'bilibili', 'youtube']
const PODCAST_MINUTES = [5, 10, 15, 30]

function OfflineSettings() {
	const queryClient = useQueryClient()
	const cache = useQuery(offlineCacheQuery)
	const [confirm, setConfirm] = useState(false)
	const bridge = window.vvplayer.cache
	const open = useMutation({ mutationFn: () => bridge.openDir() })

	const remove = useMutation({
		mutationFn: (uniqueKey: string | null) =>
			uniqueKey === null ? bridge.clear() : bridge.remove(uniqueKey),
		onSettled: () =>
			queryClient.invalidateQueries({ queryKey: offlineCacheQuery.queryKey }),
		onSuccess: () => setConfirm(false),
	})

	const error = open.error ?? (!confirm && remove.error)

	return (
		<section className='stage-card glass'>
			<h2>离线音频缓存</h2>
			<div className='stage-toolbar'>
				{cache.data && (
					<strong>总大小 {formatBytes(cache.data.totalBytes)}</strong>
				)}
				<button
					type='button'
					className='button'
					disabled={open.isPending}
					onClick={() => open.mutate()}
				>
					<FolderOpen /> 打开缓存目录
				</button>
				<button
					type='button'
					className='button danger'
					disabled={remove.isPending}
					onClick={() => {
						remove.reset()
						setConfirm(true)
					}}
				>
					<Trash2 /> 清空缓存
				</button>
			</div>
			{error && (
				<p
					className='playback-error'
					role='alert'
				>
					{error.message}
				</p>
			)}
			<FeedStatus
				busy={cache.isPending}
				error={cache.error}
				onRetry={() => void cache.refetch()}
				empty={!cache.data?.items.length}
				emptyMessage='暂无离线缓存'
			/>
			<ul className='stage-list settings-cache-list'>
				{cache.data?.items.map(({ uniqueKey, track, sizeBytes }) => (
					<li key={uniqueKey}>
						<button
							type='button'
							className='track-title'
							title={'播放 · ' + track.title}
							onClick={() => playerStore.getState().playTrack(track)}
						>
							<strong>{track.title}</strong>
							<span>{track.artistName}</span>
						</button>
						<span>{formatBytes(sizeBytes)}</span>
						<IconButton
							label={'移除缓存 · ' + track.title}
							disabled={remove.isPending}
							onClick={() => remove.mutate(uniqueKey)}
						>
							<Trash2 />
						</IconButton>
					</li>
				))}
			</ul>
			{confirm && (
				<ConfirmAction
					title='清空离线缓存'
					pending={remove.isPending}
					error={remove.error}
					onConfirm={() => remove.mutate(null)}
					onClose={() => setConfirm(false)}
				>
					删除全部已下载的离线音频？
				</ConfirmAction>
			)}
		</section>
	)
}

interface ShortcutSettingsProps {
	settings: DesktopSettings
	pending: boolean
	onUpdate: (shortcuts: ShortcutBindings) => void
}

function ShortcutSettings({
	settings,
	pending,
	onUpdate,
}: ShortcutSettingsProps) {
	const [recording, setRecording] = useState<CustomizableShortcutAction | null>(
		null,
	)

	const [conflictError, setConflictError] = useState<string | null>(null)
	const { shortcuts } = settings

	const isDefault = CUSTOMIZABLE_SHORTCUT_ACTIONS.every(
		(action) => shortcuts[action] === DEFAULT_SHORTCUTS[action],
	)

	function findShortcutConflict(
		targetAction: CustomizableShortcutAction,
		combo: string,
	): CustomizableShortcutAction | undefined {
		return CUSTOMIZABLE_SHORTCUT_ACTIONS.find(
			(other) => other !== targetAction && shortcuts[other] === combo,
		)
	}

	function resetShortcut(action: CustomizableShortcutAction) {
		const combo = DEFAULT_SHORTCUTS[action]
		const conflict = findShortcutConflict(action, combo)

		if (conflict !== undefined) {
			setConflictError(
				'默认快捷键已被「' +
					SHORTCUT_LABELS[conflict] +
					'」占用，请先修改该项或点击恢复默认',
			)

			return
		}

		setConflictError(null)
		onUpdate({ ...shortcuts, [action]: combo })
	}

	function recordShortcut(
		action: CustomizableShortcutAction,
		event: KeyboardEvent<HTMLButtonElement>,
	) {
		event.preventDefault()
		event.stopPropagation()

		const { code, ctrlKey, metaKey, altKey, shiftKey } = event

		if (code === 'Escape' && !ctrlKey && !metaKey && !altKey && !shiftKey) {
			setRecording(null)
			setConflictError(null)

			return
		}

		const combo = eventToShortcutCombo(event)

		// 只按下修饰键时继续等待完整组合
		if (combo === null) return

		const conflict = findShortcutConflict(action, combo)

		if (conflict !== undefined) {
			setConflictError('该快捷键已被「' + SHORTCUT_LABELS[conflict] + '」占用')

			return
		}

		setConflictError(null)
		setRecording(null)
		onUpdate({ ...shortcuts, [action]: combo })
	}

	return (
		<section className='stage-card glass'>
			<h2>快捷键</h2>
			<div className='stage-toolbar'>
				<button
					type='button'
					className='button'
					disabled={pending || isDefault}
					onClick={() => onUpdate({ ...DEFAULT_SHORTCUTS })}
				>
					恢复默认快捷键
				</button>
			</div>
			{conflictError && (
				<p
					className='playback-error'
					role='alert'
				>
					{conflictError}
				</p>
			)}
			<ul className='stage-list'>
				{CUSTOMIZABLE_SHORTCUT_ACTIONS.map((action) => (
					<li key={action}>
						<span>{SHORTCUT_LABELS[action]}</span>
						{recording === action ? (
							<button
								ref={(element) => element?.focus()}
								type='button'
								className='button'
								data-shortcut-recorder='true'
								onBlur={() => setRecording(null)}
								onKeyDown={(event) => recordShortcut(action, event)}
							>
								请按下新快捷键（Esc 取消）
							</button>
						) : (
							<>
								<kbd>{formatShortcutCombo(shortcuts[action])}</kbd>
								<button
									type='button'
									className='button'
									disabled={pending}
									onClick={() => {
										setConflictError(null)
										setRecording(action)
									}}
								>
									修改
								</button>
								{shortcuts[action] !== DEFAULT_SHORTCUTS[action] && (
									<button
										type='button'
										className='button'
										disabled={pending}
										onClick={() => resetShortcut(action)}
									>
										重置
									</button>
								)}
							</>
						)}
					</li>
				))}
				<li key='escape'>
					<span>关闭正在播放或播放队列</span>
					<kbd>Esc</kbd>
				</li>
			</ul>
		</section>
	)
}

function PortableData() {
	const dataDir = useQuery({
		queryKey: ['portable-data-dir'],
		queryFn: () => window.vvplayer.settings.getDataDir(),
	})

	const open = useMutation({
		mutationFn: () => window.vvplayer.settings.openDataDir(),
	})

	return (
		<section className='stage-card glass'>
			<h2>关于与便携数据</h2>
			<p>VVPlayer 0.1.0</p>
			<FeedStatus
				busy={dataDir.isPending}
				error={dataDir.error}
				onRetry={() => void dataDir.refetch()}
				empty={false}
				emptyMessage=''
			/>
			{dataDir.data && <code className='portable-path'>{dataDir.data}</code>}
			<div className='stage-toolbar'>
				<button
					type='button'
					className='button'
					disabled={open.isPending}
					onClick={() => open.mutate()}
				>
					<FolderOpen /> 打开数据目录
				</button>
			</div>
			{open.error && (
				<p
					className='playback-error'
					role='alert'
				>
					{open.error.message}
				</p>
			)}
		</section>
	)
}

export function SettingsPage({
	settings,
	overlay,
}: {
	settings: DesktopSettings
	overlay: OverlayState | null
}) {
	const queryClient = useQueryClient()

	const update = useMutation({
		mutationFn: (patch: Partial<DesktopSettings>) =>
			window.vvplayer.settings.update(patch),
		onMutate: (patch) => {
			queryClient.setQueryData(
				settingsQuery.queryKey,
				(current) => current && { ...current, ...patch },
			)
		},
		onError: () =>
			queryClient.invalidateQueries({ queryKey: settingsQuery.queryKey }),
	})

	const pending = update.isPending

	return (
		<div className='page-content stage-three-page'>
			<header className='page-header'>
				<div className='page-title'>
					<span className='page-eyebrow'>Preferences</span>
					<h1>设置</h1>
				</div>
			</header>
			{update.error && (
				<p
					className='playback-error'
					role='alert'
				>
					{update.error.message}
				</p>
			)}
			<section className='stage-card glass'>
				<h2>外观与主题</h2>
				<span
					className='settings-label'
					id='theme-mode-label'
				>
					主题模式
				</span>
				<div
					className='theme-swatches'
					role='group'
					aria-labelledby='theme-mode-label'
				>
					{THEME_MODES.map(({ id, label }) => (
						<button
							key={id}
							type='button'
							className='theme-swatch'
							data-preview={id}
							aria-pressed={settings.themeMode === id}
							disabled={pending}
							onClick={() => update.mutate({ themeMode: id })}
						>
							<span
								className='theme-swatch-preview'
								aria-hidden='true'
							>
								<i />
								<i />
								<i />
							</span>
							{label}
						</button>
					))}
				</div>
				<span
					className='settings-label'
					id='accent-preset-label'
				>
					VV 强调色
				</span>
				<div
					className='accent-presets'
					role='group'
					aria-labelledby='accent-preset-label'
				>
					{ACCENT_PRESET_IDS.map((id) => {
						const { label, rgb } = ACCENT_PRESETS[id]

						return (
							<button
								key={id}
								type='button'
								className='accent-option'
								aria-pressed={settings.accentPreset === id}
								disabled={pending}
								onClick={() => update.mutate({ accentPreset: id })}
							>
								<span
									className='accent-swatch'
									aria-hidden='true'
									style={
										rgb
											? { background: `rgb(${rgb.r} ${rgb.g} ${rgb.b})` }
											: undefined
									}
								/>
								{label}
							</button>
						)
					})}
				</div>
			</section>
			<section className='stage-card glass'>
				<h2>播放与漫游</h2>
				<div className='settings-fields'>
					<label>
						默认漫游队列长度
						<select
							className='stage-input'
							value={settings.radioQueueLength}
							disabled={pending}
							onChange={(event) => {
								const length = RADIO_QUEUE_LENGTH_OPTIONS.find(
									(option) => String(option) === event.currentTarget.value,
								)

								if (length) update.mutate({ radioQueueLength: length })
							}}
						>
							{RADIO_QUEUE_LENGTH_OPTIONS.map((length) => (
								<option
									key={length}
									value={length}
								>
									{length} 首
								</option>
							))}
						</select>
					</label>
					<label>
						默认场景
						<select
							className='stage-input'
							value={settings.defaultScene}
							disabled={pending}
							onChange={(event) => {
								const scene = SCENES.find(
									(option) => option === event.currentTarget.value,
								)

								if (scene) update.mutate({ defaultScene: scene })
							}}
						>
							{SCENES.map((scene) => (
								<option
									key={scene}
									value={scene}
								>
									{SCENE_LABELS[scene]}
								</option>
							))}
						</select>
					</label>
					<label>
						默认来源
						<select
							className='stage-input'
							value={settings.defaultSource}
							disabled={pending}
							onChange={(event) => {
								const source = SOURCES.find(
									(option) => option === event.currentTarget.value,
								)

								if (source) update.mutate({ defaultSource: source })
							}}
						>
							{SOURCES.map((source) => (
								<option
									key={source}
									value={source}
								>
									{source === 'youtube' ? 'YT Music' : SOURCE_LABELS[source]}
								</option>
							))}
						</select>
					</label>
					<label>
						播客最短时长
						<select
							className='stage-input'
							value={settings.podcastMinDurationSec}
							disabled={pending}
							onChange={(event) =>
								update.mutate({
									podcastMinDurationSec: Number(event.currentTarget.value),
								})
							}
						>
							{PODCAST_MINUTES.map((minutes) => (
								<option
									key={minutes}
									value={minutes * 60}
								>
									{minutes} 分钟
								</option>
							))}
						</select>
					</label>
				</div>
				<label className='settings-check'>
					<input
						type='checkbox'
						checked={settings.podcastAutoResume}
						disabled={pending}
						onChange={(event) =>
							update.mutate({ podcastAutoResume: event.currentTarget.checked })
						}
					/>
					播客自动续播
				</label>
				<label className='settings-check'>
					<input
						type='checkbox'
						checked={settings.closeToTray}
						disabled={pending}
						onChange={(event) =>
							update.mutate({ closeToTray: event.currentTarget.checked })
						}
					/>
					关闭主窗口时最小化到托盘
				</label>
			</section>
			<OfflineSettings />
			<section className='stage-card glass'>
				<h2>桌面悬浮词</h2>
				<OverlayControls config={overlay} />
			</section>
			<BackupSettings />
			<ShortcutSettings
				settings={settings}
				pending={pending}
				onUpdate={(shortcuts) => update.mutate({ shortcuts })}
			/>
			<PortableData />
		</div>
	)
}
