import type { ReactNode } from 'react'

import { Spinner } from '@/components/Controls'
import { DesktopDialog } from '@/components/DesktopDialog'

interface ConfirmActionProps {
	title: string
	children: ReactNode
	pending: boolean
	error: Error | null
	onConfirm: () => void
	onClose: () => void
}

export function ConfirmAction({
	title,
	children,
	pending,
	error,
	onConfirm,
	onClose,
}: ConfirmActionProps) {
	return (
		<DesktopDialog
			title={title}
			busy={pending}
			onClose={onClose}
		>
			<p>{children}</p>
			{error && (
				<p
					role='alert'
					className='playback-error'
				>
					{error.message}
				</p>
			)}
			<div className='dialog-actions'>
				<button
					type='button'
					className='button'
					disabled={pending}
					onClick={onClose}
				>
					取消
				</button>
				<button
					type='button'
					className='button danger'
					disabled={pending}
					onClick={onConfirm}
				>
					{pending && <Spinner />} 确认
				</button>
			</div>
		</DesktopDialog>
	)
}
