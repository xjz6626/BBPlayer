import { randomUUID } from 'node:crypto'

import type { UnifiedTrack } from '@bbplayer/vv-core'

import type { IpcArgs, LocalPlaylist } from '../shared/ipc'

import type { DesktopStorage } from './storage'

type LocalArgs<
	Method extends
		| 'updateLocalPlaylist'
		| 'addTracksToLocalPlaylist'
		| 'removeTrackFromLocalPlaylist'
		| 'reorderLocalPlaylistTrack',
> = IpcArgs<`library:${Method}`>[0]

function playlistName(name: string) {
	const trimmed = name.trim()

	if (!trimmed) throw new TypeError('Playlist name is required')

	return trimmed
}

export class LocalLibrary {
	constructor(private readonly storage: DesktopStorage) {}

	listLocalPlaylists() {
		return this.storage.getPlaylists()
	}

	createLocalPlaylist(
		name: string,
		description = '',
		tracks: UnifiedTrack[] = [],
	) {
		const now = Date.now()

		const playlist: LocalPlaylist = {
			id: randomUUID(),
			name: playlistName(name),
			description: description.trim(),
			tracks: [
				...new Map(tracks.map((track) => [track.uniqueKey, track])).values(),
			],
			createdAt: now,
			updatedAt: now,
		}

		this.storage.setPlaylists([...this.listLocalPlaylists(), playlist])

		return playlist
	}

	private changePlaylist(
		id: string,
		update: (playlist: LocalPlaylist) => void,
	) {
		const playlists = this.listLocalPlaylists()
		const playlist = playlists.find((entry) => entry.id === id)

		if (!playlist) throw new Error('Local playlist does not exist')
		update(playlist)
		playlist.updatedAt = Date.now()
		this.storage.setPlaylists(playlists)

		return playlist
	}

	updateLocalPlaylist({
		id,
		name,
		description,
	}: LocalArgs<'updateLocalPlaylist'>) {
		return this.changePlaylist(id, (playlist) => {
			if (name !== undefined) playlist.name = playlistName(name)

			if (description !== undefined) playlist.description = description.trim()
		})
	}

	deleteLocalPlaylist(id: string) {
		const playlists = this.listLocalPlaylists()
		const remaining = playlists.filter((entry) => entry.id !== id)

		if (remaining.length !== playlists.length)
			this.storage.setPlaylists(remaining)
	}

	addTracksToLocalPlaylist({
		id,
		tracks,
	}: LocalArgs<'addTracksToLocalPlaylist'>) {
		return this.changePlaylist(id, (playlist) => {
			const keys = new Set(playlist.tracks.map((track) => track.uniqueKey))

			for (const track of tracks) {
				if (keys.has(track.uniqueKey)) continue
				keys.add(track.uniqueKey)
				playlist.tracks.push(track)
			}
		})
	}

	removeTrackFromLocalPlaylist({
		id,
		uniqueKey,
	}: LocalArgs<'removeTrackFromLocalPlaylist'>) {
		return this.changePlaylist(id, (playlist) => {
			playlist.tracks = playlist.tracks.filter(
				(track) => track.uniqueKey !== uniqueKey,
			)
		})
	}

	reorderLocalPlaylistTrack({
		id,
		fromIndex,
		toIndex,
	}: LocalArgs<'reorderLocalPlaylistTrack'>) {
		return this.changePlaylist(id, (playlist) => {
			for (const index of [fromIndex, toIndex]) {
				if (
					!Number.isInteger(index) ||
					index < 0 ||
					index >= playlist.tracks.length
				)
					throw new RangeError('Playlist track index is out of range')
			}

			const [track] = playlist.tracks.splice(fromIndex, 1)
			playlist.tracks.splice(toIndex, 0, track)
		})
	}
}
