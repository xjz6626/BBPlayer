import { X } from 'lucide-react'
import { useEffect, useId, useRef, type ReactNode } from 'react'

import { IconButton } from '@/components/Controls'

interface DesktopDialogProps {
	title: string
	onClose: () => void
	children: ReactNode
	busy?: boolean
}

export function DesktopDialog({
	title,
	onClose,
	children,
	busy,
}: DesktopDialogProps) {
	const id = useId()
	const ref = useRef<HTMLDialogElement>(null)

	useEffect(() => {
		const dialog = ref.current
		dialog?.showModal()

		return () => dialog?.close()
	}, [])

	return (
		<dialog
			className='cookie-dialog glass desktop-dialog'
			ref={ref}
			aria-labelledby={id}
			onCancel={(event) => {
				event.preventDefault()

				if (!busy) onClose()
			}}
		>
			<div className='section-heading'>
				<h2 id={id}>{title}</h2>
				<IconButton
					label='关闭'
					disabled={busy}
					onClick={onClose}
				>
					<X />
				</IconButton>
			</div>
			{children}
		</dialog>
	)
}
