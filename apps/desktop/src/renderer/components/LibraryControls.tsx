import type { UnifiedTrack } from '@bbplayer/vv-core'
import { useMutation } from '@tanstack/react-query'
import { ListPlus, Play } from 'lucide-react'
import type { ReactNode } from 'react'

import { Spinner } from '@/components/Controls'
import { CoverImage } from '@/components/CoverImage'
import { openAddToPlaylist } from '@/stores/useDesktopViews'
import { playerStore } from '@/stores/usePlayerStore'

interface CollectionEntryProps {
	title: string
	subtitle?: string
	cover?: string | null
	active?: boolean
	onClick: () => void
}

export function CollectionEntry({
	title,
	subtitle,
	cover,
	active,
	onClick,
}: CollectionEntryProps) {
	return (
		<button
			type='button'
			className='collection-entry'
			aria-pressed={active}
			onClick={onClick}
		>
			<CoverImage url={cover} />
			<span className='collection-copy'>
				<strong>{title}</strong>
				{subtitle && <small>{subtitle}</small>}
			</span>
		</button>
	)
}

interface CollectionActionsProps {
	tracks: UnifiedTrack[]
	loadAll?: () => Promise<UnifiedTrack[]>
	disabled?: boolean
	children?: ReactNode
}

export function CollectionActions({
	tracks,
	loadAll,
	disabled,
	children,
}: CollectionActionsProps) {
	const action = useMutation({
		mutationFn: async (kind: 'play' | 'import') => {
			const selected = loadAll ? await loadAll() : tracks

			if (!selected.length) {
				playerStore.getState().pushToast('歌单中没有歌曲')

				return
			}

			if (kind === 'play') playerStore.getState().playQueue(selected)
			else openAddToPlaylist(selected, true)
		},
	})

	return (
		<div className='stage-toolbar'>
			<button
				type='button'
				className='button primary'
				disabled={disabled || action.isPending || (!tracks.length && !loadAll)}
				onClick={() => action.mutate('play')}
			>
				{action.isPending && action.variables === 'play' ? (
					<Spinner />
				) : (
					<Play />
				)}{' '}
				播放全部
			</button>
			{loadAll && (
				<button
					type='button'
					className='button'
					disabled={disabled || action.isPending}
					onClick={() => action.mutate('import')}
				>
					{action.isPending && action.variables === 'import' ? (
						<Spinner />
					) : (
						<ListPlus />
					)}{' '}
					导入到本地歌单
				</button>
			)}
			{children}
			{action.error && (
				<p
					className='playback-error'
					role='alert'
				>
					{action.error.message}
				</p>
			)}
		</div>
	)
}

export function LibraryLoadMore({
	busy,
	onLoad,
}: {
	busy: boolean
	onLoad: () => void
}) {
	return (
		<div className='load-more'>
			<button
				type='button'
				className='button'
				disabled={busy}
				onClick={onLoad}
			>
				{busy && <Spinner />} 加载更多
			</button>
		</div>
	)
}

interface LibraryTabsProps<Value extends string> {
	label: string
	items: readonly { id: Value; label: string }[]
	value: Value
	onChange: (value: Value) => void
	secondary?: boolean
}

export function LibraryTabs<Value extends string>({
	label,
	items,
	value,
	onChange,
	secondary,
}: LibraryTabsProps<Value>) {
	return (
		<div
			className={secondary ? 'choice-group' : 'stage-tabs'}
			role='group'
			aria-label={label}
		>
			{items.map((item) => (
				<button
					key={item.id}
					type='button'
					className={secondary ? 'pill' : undefined}
					aria-pressed={item.id === value}
					onClick={() => onChange(item.id)}
				>
					{item.label}
				</button>
			))}
		</div>
	)
}
