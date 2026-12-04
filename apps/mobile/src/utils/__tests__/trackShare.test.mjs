import assert from 'node:assert/strict'
import test from 'node:test'

import { tsModuleLoader } from '../../test/loadTsModule.mjs'

const { getTrackShareUrl } = tsModuleLoader()('utils/trackShare.ts')

test('YouTube song and lyrics shares use the exact Music video and never a Bilibili page parameter', () => {
	const track = {
		source: 'youtube',
		youtubeMetadata: { videoId: 'MTXs3LIAE24' },
	}

	assert.equal(
		getTrackShareUrl(track),
		'https://music.youtube.com/watch?v=MTXs3LIAE24',
	)
	assert.equal(getTrackShareUrl(track, 3), getTrackShareUrl(track))
})

test('Bilibili sharing preserves the BBPlayer link, escaping and optional multipage parameter', () => {
	const track = {
		source: 'bilibili',
		uniqueKey: 'bilibili::BV123::42',
		title: '歌 & 曲',
		coverUrl: 'https://cover/?a=1&b=2',
	}

	const url = new URL(getTrackShareUrl(track, 2))
	assert.equal(
		url.origin + url.pathname,
		'https://bbplayer.roitium.com/share/track',
	)
	assert.equal(url.searchParams.get('id'), track.uniqueKey)
	assert.equal(url.searchParams.get('title'), track.title)
	assert.equal(url.searchParams.get('cover'), track.coverUrl)
	assert.equal(url.searchParams.get('p'), '2')
	assert.equal(new URL(getTrackShareUrl(track)).searchParams.has('p'), false)
})
