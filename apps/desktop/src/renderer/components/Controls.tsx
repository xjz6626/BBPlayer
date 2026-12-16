import {
	RADIO_QUEUE_LENGTH_OPTIONS,
	type RadioQueueLength,
	type VVScene,
	type VVSourceFilter,
} from '@bbplayer/vv-core'
import { LoaderCircle } from 'lucide-react'
import type { ComponentProps, ReactNode } from 'react'

import { SCENE_LABELS, SOURCE_LABELS } from '@/utils/format'

const SCENES: VVScene[] = ['all', 'vocaloid_cn', 'vocaloid_jp', 'anime']
const SOURCES: VVSourceFilter[] = ['all', 'bilibili', 'youtube']

interface IconButtonProps extends ComponentProps<'button'> {
	label: string
}

export function IconButton({
	label,
	className = '',
	...props
}: IconButtonProps) {
	return (
		<button
			type='button'
			className={'icon-button ' + className}
			aria-label={label}
			title={label}
			{...props}
		/>
	)
}

export function Spinner() {
	return (
		<LoaderCircle
			className='spinner'
			aria-hidden='true'
		/>
	)
}

interface ChoiceGroupProps<Value extends string | number> {
	label: string
	options: readonly Value[]
	value: Value
	onChange: (value: Value) => void
	renderLabel: (value: Value) => ReactNode
	disabled?: boolean
}

function ChoiceGroup<Value extends string | number>({
	label,
	options,
	value,
	onChange,
	renderLabel,
	disabled,
}: ChoiceGroupProps<Value>) {
	return (
		<div
			className='choice-group'
			role='group'
			aria-label={label}
		>
			{options.map((option) => (
				<button
					type='button'
					className='pill'
					key={option}
					aria-pressed={option === value}
					disabled={disabled}
					onClick={() => onChange(option)}
				>
					{renderLabel(option)}
				</button>
			))}
		</div>
	)
}

interface FiltersProps {
	scene: VVScene
	source: VVSourceFilter
	onSceneChange: (scene: VVScene) => void
	onSourceChange: (source: VVSourceFilter) => void
}

export function TrackFilters({
	scene,
	source,
	onSceneChange,
	onSourceChange,
}: FiltersProps) {
	return (
		<div className='track-filters'>
			<ChoiceGroup
				label='场景'
				options={SCENES}
				value={scene}
				onChange={onSceneChange}
				renderLabel={(value) => SCENE_LABELS[value]}
			/>
			<ChoiceGroup
				label='来源'
				options={SOURCES}
				value={source}
				onChange={onSourceChange}
				renderLabel={(value) =>
					value === 'youtube' ? 'YT Music' : SOURCE_LABELS[value]
				}
			/>
		</div>
	)
}

interface QueueLengthPickerProps {
	value: RadioQueueLength
	onChange: (value: RadioQueueLength) => void
	disabled: boolean
}

export function QueueLengthPicker({
	value,
	onChange,
	disabled,
}: QueueLengthPickerProps) {
	return (
		<ChoiceGroup
			label='漫游队列长度'
			options={RADIO_QUEUE_LENGTH_OPTIONS}
			value={value}
			onChange={onChange}
			renderLabel={(length) => length}
			disabled={disabled}
		/>
	)
}

interface FeedStatusProps {
	busy: boolean
	error: Error | null
	onRetry: () => void
	empty: boolean
	emptyMessage: string
}

export function FeedStatus({
	busy,
	error,
	onRetry,
	empty,
	emptyMessage,
}: FeedStatusProps) {
	if (busy)
		return (
			<div
				className='feed-status'
				role='status'
			>
				<Spinner /> 正在加载
			</div>
		)

	if (error)
		return (
			<div
				className='feed-status'
				role='alert'
			>
				<span>{error.message}</span>
				<button
					type='button'
					className='button'
					onClick={onRetry}
				>
					重试
				</button>
			</div>
		)

	if (empty) return <div className='feed-status'>{emptyMessage}</div>

	return null
}
