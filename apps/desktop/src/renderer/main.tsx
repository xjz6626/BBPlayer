import { Component, type ReactNode } from 'react'
import { createRoot } from 'react-dom/client'

import { App } from '@/App'
import { LyricsOverlayPage } from '@/pages/LyricsOverlayPage'

const root = document.getElementById('root')

if (!root) throw new Error('Missing renderer root')

const isOverlay =
	new URLSearchParams(location.search).get('mode') === 'lyrics-overlay'

interface RendererErrorState {
	error: Error | null
}

class RendererErrorBoundary extends Component<
	{ children: ReactNode },
	RendererErrorState
> {
	state: RendererErrorState = { error: null }

	static getDerivedStateFromError(error: Error) {
		return { error }
	}

	render() {
		if (this.state.error) {
			return (
				<main
					style={{
						minHeight: '100vh',
						padding: 32,
						background: '#090d16',
						color: '#eef2fb',
						fontFamily: 'system-ui, sans-serif',
					}}
				>
					<h1>VVPlayer 遇到问题</h1>
					<p style={{ marginTop: 12 }}>
						{this.state.error.message || '界面无法加载，请重启应用。'}
					</p>
				</main>
			)
		}

		return this.props.children
	}
}

if (isOverlay) document.documentElement.dataset.mode = 'lyrics-overlay'

createRoot(root).render(
	<RendererErrorBoundary>
		{isOverlay ? <LyricsOverlayPage /> : <App />}
	</RendererErrorBoundary>,
)
