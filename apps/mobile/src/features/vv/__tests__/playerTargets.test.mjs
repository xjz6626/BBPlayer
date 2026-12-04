import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

import ts from 'typescript'

const module = { exports: {} }

const code = ts.transpileModule(
	readFileSync(new URL('../playerTargets.ts', import.meta.url), 'utf8'),
	{
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ES2022,
		},
	},
).outputText

vm.runInNewContext(code, { module, exports: module.exports })

const {
	extractYouTubeChannelId,
	getPlayerArtistTarget,
	playerTrackToYouTubeSong,
} = module.exports

test('YouTube channel IDs support stored URLs, bare IDs and URL parameters', () => {
	for (const remoteId of [
		'UCa_B-123',
		'https://www.youtube.com/channel/UCa_B-123',
		'https://music.youtube.com/channel/UCa_B-123?feature=shared',
	])
		assert.equal(extractYouTubeChannelId(remoteId), 'UCa_B-123')

	for (const remoteId of [
		null,
		undefined,
		'',
		'name:初音ミク',
		'@artist',
		'UC',
		'12345',
	])
		assert.equal(extractYouTubeChannelId(remoteId), null)
})

test('Bilibili artists keep their uploader target', () => {
	const target = getPlayerArtistTarget({
		source: 'bilibili',
		artist: { name: 'UP', remoteId: '12345' },
	})

	assert.equal(target.pathname, '/playlist/remote/uploader/[mid]')
	assert.equal(target.params.mid, '12345')
})

test('YouTube artists use their channel ID, never the Bilibili uploader route', () => {
	for (const remoteId of [
		'UCartist_123',
		'https://www.youtube.com/channel/UCartist_123',
	]) {
		const target = getPlayerArtistTarget({
			source: 'youtube',
			artist: { name: 'P主', remoteId },
		})

		assert.equal(target.pathname, '/youtube-music')
		assert.equal(target.params.kind, 'artist')
		assert.equal(target.params.browseId, 'UCartist_123')
		assert.equal(target.params.title, 'P主')
	}
})

test('YouTube artists without a channel fall back to global name search', () => {
	for (const remoteId of ['name:初音ミク', null, '', '12345']) {
		const target = getPlayerArtistTarget({
			source: 'youtube',
			artist: { name: '初音ミク', remoteId },
		})

		assert.equal(
			target.pathname,
			'/playlist/remote/search-result/global/[query]',
		)
		assert.equal(target.params.query, '初音ミク')
	}

	assert.equal(getPlayerArtistTarget({ source: 'youtube', artist: null }), null)
	assert.equal(
		getPlayerArtistTarget({
			source: 'youtube',
			artist: { name: ' ', remoteId: null },
		}),
		null,
	)
})

test('stored player tracks provide the metadata required by YouTube playlist and like actions', () => {
	const song = playerTrackToYouTubeSong({
		source: 'youtube',
		youtubeMetadata: { videoId: 'song1234567' },
		title: 'Song',
		artist: {
			name: 'Artist',
			remoteId: 'https://www.youtube.com/channel/UCartist',
		},
		coverUrl: null,
		duration: 123,
	})

	assert.equal(song.kind, 'song')
	assert.equal(song.videoId, 'song1234567')
	assert.equal(song.artistChannelId, 'UCartist')
	assert.equal(song.artistName, 'Artist')
	assert.equal(song.duration, 123)

	const noArtist = playerTrackToYouTubeSong({
		youtubeMetadata: { videoId: 'id' },
		title: 'Title',
		artist: null,
		coverUrl: null,
		duration: 0,
	})

	assert.equal(noArtist.artistChannelId, undefined)
	assert.equal(noArtist.artistUrl, '')
})

test('comments route to Bilibili or Android YouTube and stay unavailable for local tracks', () => {
	const { getPlayerCommentsTarget } = module.exports

	const youtube = {
		source: 'youtube',
		youtubeMetadata: { videoId: 'MTXs3LIAE24' },
	}

	const target = getPlayerCommentsTarget(youtube, true)
	assert.equal(target.pathname, '/comments/youtube/[videoId]')
	assert.equal(target.params.videoId, youtube.youtubeMetadata.videoId)
	assert.equal(getPlayerCommentsTarget(youtube, false), null)
	assert.equal(
		getPlayerCommentsTarget(
			{ source: 'bilibili', bilibiliMetadata: { bvid: 'BV123' } },
			false,
		).params.bvid,
		'BV123',
	)
	assert.equal(getPlayerCommentsTarget({ source: 'local' }, true), null)
	assert.equal(getPlayerCommentsTarget(null, true), null)
})
