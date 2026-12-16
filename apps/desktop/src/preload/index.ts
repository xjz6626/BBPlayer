import { contextBridge, ipcRenderer, type IpcRendererEvent } from 'electron'

import {
	desktopBridgeKey,
	mediaControlChannel,
	overlayConfigChannel,
	overlayPlaybackChannel,
	prepareQuitChannel,
	quitReadyChannel,
	type IpcArgs,
	type IpcChannel,
	type IpcResult,
	type MediaControlAction,
	type OverlayPlaybackState,
	type OverlayState,
	type VVPlayerBridge,
} from '../shared/ipc'

function invoke<Channel extends IpcChannel>(
	channel: Channel,
	...args: IpcArgs<Channel>
): Promise<IpcResult<Channel>> {
	return ipcRenderer.invoke(channel, ...args)
}

interface EventPayloads {
	[mediaControlChannel]: MediaControlAction
	[overlayPlaybackChannel]: OverlayPlaybackState
	[overlayConfigChannel]: OverlayState
}

function subscribe<Channel extends keyof EventPayloads>(
	channel: Channel,
	callback: (payload: EventPayloads[Channel]) => void,
) {
	const listener = (
		_event: IpcRendererEvent,
		payload: EventPayloads[Channel],
	) => callback(payload)

	ipcRenderer.on(channel, listener)

	return () => {
		ipcRenderer.removeListener(channel, listener)
	}
}

const bridge: VVPlayerBridge = {
	auth: {
		getState: () => invoke('auth:getState'),
		loginBilibili: () => invoke('auth:loginBilibili'),
		importBilibiliCookie: (cookie) =>
			invoke('auth:importBilibiliCookie', cookie),
		importYouTubeSession: (input) => invoke('auth:importYouTubeSession', input),
		logoutBilibili: () => invoke('auth:logoutBilibili'),
		loginYouTube: () => invoke('auth:loginYouTube'),
		logoutYouTube: () => invoke('auth:logoutYouTube'),
	},
	settings: {
		get: () => invoke('settings:get'),
		update: (patch) => invoke('settings:update', patch),
		getDataDir: () => invoke('settings:getDataDir'),
		openDataDir: () => invoke('settings:openDataDir'),
	},
	cache: {
		list: () => invoke('cache:list'),
		downloadTrack: (track) => invoke('cache:downloadTrack', track),
		downloadTracks: (tracks) => invoke('cache:downloadTracks', tracks),
		remove: (uniqueKey) => invoke('cache:remove', uniqueKey),
		clear: () => invoke('cache:clear'),
		openDir: () => invoke('cache:openDir'),
	},
	stats: {
		recordPlayDuration: (params) => invoke('stats:recordPlayDuration', params),
		getSummary: (days) => invoke('stats:getSummary', days),
		getHistory: (params) => invoke('stats:getHistory', params),
		clearHistory: () => invoke('stats:clearHistory'),
	},
	podcast: {
		getResumePosition: (uniqueKey) =>
			invoke('podcast:getResumePosition', uniqueKey),
		saveResumePosition: (params) =>
			invoke('podcast:saveResumePosition', params),
		clearResumePosition: (uniqueKey) =>
			invoke('podcast:clearResumePosition', uniqueKey),
		listResumePositions: () => invoke('podcast:listResumePositions'),
	},
	subtitles: {
		getBiliSubtitles: (track) => invoke('subtitles:getBiliSubtitles', track),
		loadBiliSubtitleTrack: (url) =>
			invoke('subtitles:loadBiliSubtitleTrack', url),
		exportLrc: (params) => invoke('subtitles:exportLrc', params),
	},
	backup: {
		exportLocal: () => invoke('backup:exportLocal'),
		importLocal: (mode) => invoke('backup:importLocal', mode),
		getWebDavConfig: () => invoke('backup:getWebDavConfig'),
		saveWebDavConfig: (config) => invoke('backup:saveWebDavConfig', config),
		testWebDav: () => invoke('backup:testWebDav'),
		listWebDavBackups: () => invoke('backup:listWebDavBackups'),
		uploadWebDavBackup: () => invoke('backup:uploadWebDavBackup'),
		restoreWebDavBackup: (params) =>
			invoke('backup:restoreWebDavBackup', params),
	},
	discover: {
		getHome: (params) => invoke('discover:getHome', params),
		getThemeFeed: (params) => invoke('discover:getThemeFeed', params),
		getWeeklyRank: (refresh) => invoke('discover:getWeeklyRank', refresh),
	},
	search: {
		query: (params) => invoke('search:query', params),
	},
	player: {
		resolveStreamUrl: (track) => invoke('player:resolveStreamUrl', track),
		getImageProxyUrl: (url) => invoke('player:getImageProxyUrl', url),
		recordHistory: (track) => invoke('player:recordHistory', track),
	},
	radio: {
		startRoaming: (params) => invoke('radio:startRoaming', params),
		startSimilarRadio: (params) => invoke('radio:startSimilarRadio', params),
	},
	favorite: {
		favoriteTracksSmart: (tracks) =>
			invoke('favorite:favoriteTracksSmart', tracks),
	},
	lyrics: {
		getForTrack: (track) => invoke('lyrics:getForTrack', track),
		searchCandidates: (params) => invoke('lyrics:searchCandidates', params),
		selectCandidate: (params) => invoke('lyrics:selectCandidate', params),
		saveOverride: (params) => invoke('lyrics:saveOverride', params),
		setOffset: (params) => invoke('lyrics:setOffset', params),
		resetOverride: (uniqueKey) => invoke('lyrics:resetOverride', uniqueKey),
	},
	overlay: {
		getState: () => invoke('overlay:getState'),
		getPlayback: () => invoke('overlay:getPlayback'),
		toggle: () => invoke('overlay:toggle'),
		setVisible: (visible) => invoke('overlay:setVisible', visible),
		setLocked: (locked) => invoke('overlay:setLocked', locked),
		updateConfig: (patch) => invoke('overlay:updateConfig', patch),
		pushPlayback: (payload) => invoke('overlay:pushPlayback', payload),
		onPlaybackUpdate: (callback) => subscribe(overlayPlaybackChannel, callback),
		onConfigUpdate: (callback) => subscribe(overlayConfigChannel, callback),
	},
	comments: {
		getMain: (params) => invoke('comments:getMain', params),
		getReplies: (params) => invoke('comments:getReplies', params),
		toggleLike: (params) => invoke('comments:toggleLike', params),
	},
	library: {
		listLocalPlaylists: () => invoke('library:listLocalPlaylists'),
		createLocalPlaylist: (params) =>
			invoke('library:createLocalPlaylist', params),
		updateLocalPlaylist: (params) =>
			invoke('library:updateLocalPlaylist', params),
		deleteLocalPlaylist: (id) => invoke('library:deleteLocalPlaylist', id),
		addTracksToLocalPlaylist: (params) =>
			invoke('library:addTracksToLocalPlaylist', params),
		removeTrackFromLocalPlaylist: (params) =>
			invoke('library:removeTrackFromLocalPlaylist', params),
		reorderLocalPlaylistTrack: (params) =>
			invoke('library:reorderLocalPlaylistTrack', params),
		getBiliFavorites: () => invoke('library:getBiliFavorites'),
		getBiliFavoriteTracks: (params) =>
			invoke('library:getBiliFavoriteTracks', params),
		getBiliCollections: (page) => invoke('library:getBiliCollections', page),
		getBiliCollectionTracks: (params) =>
			invoke('library:getBiliCollectionTracks', params),
		getBiliWatchLater: () => invoke('library:getBiliWatchLater'),
		removeBiliWatchLater: (aid) => invoke('library:removeBiliWatchLater', aid),
		getBiliVideoPages: (bvid) => invoke('library:getBiliVideoPages', bvid),
		getYtmLibrarySection: (section) =>
			invoke('library:getYtmLibrarySection', section),
		getYtmCollectionDetail: (params) =>
			invoke('library:getYtmCollectionDetail', params),
		getYtmEditablePlaylists: () => invoke('library:getYtmEditablePlaylists'),
		createYtmPlaylist: (params) => invoke('library:createYtmPlaylist', params),
		editYtmPlaylist: (params) => invoke('library:editYtmPlaylist', params),
	},
	externalImport: {
		importPlaylist: (params) => invoke('externalImport:importPlaylist', params),
	},
	window: {
		minimize: () => invoke('window:minimize'),
		toggleMaximize: () => invoke('window:toggleMaximize'),
		close: () => invoke('window:close'),
		onMediaControl: (callback) => subscribe(mediaControlChannel, callback),
		onPrepareQuit: (callback) => {
			const listener = () => callback()

			ipcRenderer.on(prepareQuitChannel, listener)

			return () => {
				ipcRenderer.removeListener(prepareQuitChannel, listener)
			}
		},
		confirmQuitReady: () => ipcRenderer.send(quitReadyChannel),
	},
}

contextBridge.exposeInMainWorld(desktopBridgeKey, bridge)
