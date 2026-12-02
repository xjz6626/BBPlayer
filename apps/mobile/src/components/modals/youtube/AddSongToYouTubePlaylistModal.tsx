import { AddSongToYouTubePlaylistModal as PlaylistPicker } from '@/features/youtube/AddSongToYouTubePlaylistModal'
import { useModalStore } from '@/hooks/stores/useModalStore'
import type { ModalPropsMap } from '@/types/navigation'

export default function AddSongToYouTubePlaylistModal({
	song,
}: ModalPropsMap['AddSongToYouTubePlaylist']) {
	return (
		<PlaylistPicker
			song={song}
			hosted
			onDismiss={() =>
				useModalStore.getState().close('AddSongToYouTubePlaylist')
			}
		/>
	)
}
