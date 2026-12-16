import { Cookie, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { IconButton, Spinner } from '@/components/Controls'

interface BiliCookieModalProps {
	busy: boolean
	error: string | null
	onClose: () => void
	onImport: (cookie: string) => void
}

export function BiliCookieModal({
	busy,
	error,
	onClose,
	onImport,
}: BiliCookieModalProps) {
	const dialogRef = useRef<HTMLDialogElement>(null)
	const [cookie, setCookie] = useState('')

	useEffect(() => {
		const dialog = dialogRef.current
		dialog?.showModal()

		return () => {
			dialog?.close()
		}
	}, [])

	return (
		<dialog
			className='cookie-dialog glass'
			ref={dialogRef}
			aria-labelledby='cookie-title'
			onCancel={(event) => {
				event.preventDefault()

				if (!busy) onClose()
			}}
		>
			<form
				onSubmit={(event) => {
					event.preventDefault()

					if (cookie.trim() && !busy) onImport(cookie.trim())
				}}
			>
				<div className='section-heading'>
					<h2 id='cookie-title'>
						<Cookie /> 导入 Bilibili Cookie
					</h2>
					<IconButton
						label='关闭'
						disabled={busy}
						onClick={onClose}
					>
						<X />
					</IconButton>
				</div>
				<label className='cookie-field'>
					<span>Cookie 字符串</span>
					<textarea
						rows={5}
						autoComplete='off'
						spellCheck={false}
						required
						disabled={busy}
						value={cookie}
						onChange={(event) => setCookie(event.currentTarget.value)}
					/>
				</label>
				{error && (
					<p
						className='playback-error'
						role='alert'
					>
						{error}
					</p>
				)}
				<div className='dialog-actions'>
					<button
						type='button'
						className='button'
						disabled={busy}
						onClick={onClose}
					>
						取消
					</button>
					<button
						type='submit'
						className='button primary'
						disabled={busy || !cookie.trim()}
					>
						{busy && <Spinner />} 导入并登录
					</button>
				</div>
			</form>
		</dialog>
	)
}
