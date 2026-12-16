import { CircleAlert, CircleCheck, Info, X } from 'lucide-react'

import { IconButton } from '@/components/Controls'
import { usePlayerStore } from '@/stores/usePlayerStore'

const TOAST_ICONS = { error: CircleAlert, success: CircleCheck, info: Info }

export function ToastHost() {
	const toasts = usePlayerStore((state) => state.toasts)
	const dismissToast = usePlayerStore((state) => state.dismissToast)

	return (
		<div
			className='toast-host'
			aria-live='polite'
			aria-relevant='additions'
		>
			{toasts.map(({ id, kind, message }) => {
				const Icon = TOAST_ICONS[kind]

				return (
					<div
						className='toast glass'
						data-kind={kind}
						key={id}
					>
						<Icon aria-hidden='true' />
						<span>{message}</span>
						<IconButton
							label='关闭通知'
							onClick={() => dismissToast(id)}
						>
							<X />
						</IconButton>
					</div>
				)
			})}
		</div>
	)
}
