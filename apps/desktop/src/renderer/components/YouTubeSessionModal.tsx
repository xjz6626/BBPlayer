import { Cookie, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { IconButton, Spinner } from '@/components/Controls'

interface YouTubeSessionModalProps {
	busy: boolean
	error: string | null
	onClose: () => void
	onImport: (input: string) => void
}

export function YouTubeSessionModal({
	busy,
	error,
	onClose,
	onImport,
}: YouTubeSessionModalProps) {
	const dialogRef = useRef<HTMLDialogElement>(null)
	const [input, setInput] = useState('')

	useEffect(() => {
		const dialog = dialogRef.current
		dialog?.showModal()

		return () => dialog?.close()
	}, [])

	return (
		<dialog
			className='cookie-dialog glass'
			ref={dialogRef}
			aria-labelledby='youtube-cookie-title'
			onCancel={(event) => {
				event.preventDefault()

				if (!busy) onClose()
			}}
		>
			<form
				onSubmit={(event) => {
					event.preventDefault()

					if (input.trim() && !busy) onImport(input.trim())
				}}
			>
				<div className='section-heading'>
					<h2 id='youtube-cookie-title'>
						<Cookie /> 导入 YouTube Music Cookie/JSON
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
					<span>Cookie 字符串或浏览器 Cookie JSON</span>
					<textarea
						rows={7}
						autoComplete='off'
						spellCheck={false}
						required
						disabled={busy}
						value={input}
						onChange={(event) => setInput(event.currentTarget.value)}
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
						disabled={busy || !input.trim()}
					>
						{busy && <Spinner />} 导入并登录
					</button>
				</div>
			</form>
		</dialog>
	)
}
