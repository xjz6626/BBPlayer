import type { UnifiedTrack } from '@bbplayer/vv-core'
import { create } from 'zustand'

import { playerStore, selectCurrentTrack } from '@/stores/usePlayerStore'

export type NowPlayingTab = 'lyrics' | 'subtitles' | 'comments'

interface NowPlayingSelection {
	tab: NowPlayingTab
	preview: UnifiedTrack | null
}

type TrackModal =
	| { kind: 'playlist'; tracks: UnifiedTrack[]; localOnly: boolean }
	| { kind: 'pages'; bvid: string }

interface DesktopViews {
	nowPlaying: NowPlayingSelection | null
	trackModal: TrackModal | null
}

export const useDesktopViews = create<DesktopViews>(() => ({
	nowPlaying: null,
	trackModal: null,
}))

export function openNowPlaying(tab: NowPlayingTab, track?: UnifiedTrack) {
	const playing = selectCurrentTrack(playerStore.getState())
	const preview = track && track.uniqueKey !== playing?.uniqueKey ? track : null

	useDesktopViews.setState({ nowPlaying: { tab, preview } })
}

export function closeNowPlaying() {
	useDesktopViews.setState({ nowPlaying: null })
}

export function openAddToPlaylist(tracks: UnifiedTrack[], localOnly = false) {
	useDesktopViews.setState({
		trackModal: { kind: 'playlist', tracks, localOnly },
	})
}

export function openBiliPages(bvid: string) {
	useDesktopViews.setState({ trackModal: { kind: 'pages', bvid } })
}

export function closeTrackModal() {
	useDesktopViews.setState({ trackModal: null })
}
