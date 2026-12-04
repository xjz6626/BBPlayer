import assert from 'node:assert/strict'
import test from 'node:test'

import { tsModuleLoader } from '../../test/loadTsModule.mjs'

const {
	resolveYouTubeImageUrl: youtube,
	resolveCoverImageUrl: cover,
	resolveBilibiliImageUrl: bili,
} = tsModuleLoader()('utils/imageUrl.ts')

test('Google thumbnails retain aspect ratio, quality and transformation suffixes', () => {
	for (const host of [
		'lh3.googleusercontent.com',
		'lh5.googleusercontent.com',
		'yt3.googleusercontent.com',
		'yt3.ggpht.com',
	]) {
		const base = `https://${host}/image`
		assert.equal(
			youtube(`${base}=w120-h120-l20-rj`),
			`${base}=w720-h720-l90-rj`,
		)
		assert.equal(
			youtube(`${base}=w320-h180-l90-rj-p-k-no-nu?x=1`),
			`${base}=w720-h405-l90-rj-p-k-no-nu?x=1`,
		)
		assert.equal(youtube(`${base}=w180-h320-rj`), `${base}=w405-h720-rj`)
		assert.equal(youtube(`${base}=s120-l10-rj`), `${base}=s720-l90-rj`)
		assert.equal(youtube(`${base}=s1080-rj`), `${base}=s1080-rj`)
		assert.equal(
			youtube(`${base}=w900-h600-l100-rj`),
			`${base}=w900-h600-l100-rj`,
		)

		for (const suffix of ['=s0', '=w0-h120', '=w120-h0', ''])
			assert.equal(youtube(base + suffix), base + suffix)
	}
})

test('ytimg only upgrades unsigned small paths, preserving query and extension', () => {
	for (const host of ['i.ytimg.com', 'i1.ytimg.com', 'img.youtube.com'])
		for (const path of ['vi', 'vi_webp'])
			for (const ext of ['jpg', 'webp']) {
				const base = `https://${host}/${path}/MTXs3LIAE24/`
				assert.equal(
					youtube(`${base}mqdefault.${ext}?x=1`),
					`${base}hqdefault.${ext}?x=1`,
				)
				assert.equal(
					youtube(`${base}default.${ext}`),
					`${base}hqdefault.${ext}`,
				)

				for (const query of [
					'sqp=signature',
					'rs=signature',
					'x=1&rs=s',
					'sqp=&x=1',
				]) {
					const signed = `${base}mqdefault.${ext}?${query}`
					assert.equal(youtube(signed), signed)
				}
			}
})

test('cover resolution keeps Bilibili sizing, local files and unrelated URLs intact', () => {
	const base = 'http://i0.hdslb.com/bfs/archive/cover.jpg'
	assert.equal(cover(base, 400), bili(base, 400))
	assert.equal(
		cover(`${base}@200w_200h`, 400),
		'https://i0.hdslb.com/bfs/archive/cover.jpg@200w_200h',
	)
	assert.equal(
		cover('http://lh3.googleusercontent.com/image=s120', 400),
		'https://lh3.googleusercontent.com/image=s720',
	)
	assert.equal(
		cover('https://lh3.googleusercontent.com/image=s120', 1000),
		'https://lh3.googleusercontent.com/image=s1000',
	)

	for (const url of [
		null,
		undefined,
		'',
		'file:///cache/cover.jpg',
		'content://cover/1',
		'https://example.com/image=s120',
		'https://lh3.googleusercontent.com.evil.test/image=s120',
	])
		assert.equal(cover(url), url)
	assert.equal(youtube('http://example.com/image'), 'https://example.com/image')
	assert.equal(
		youtube('https://lh3.googleusercontent.com/image=s120', NaN),
		'https://lh3.googleusercontent.com/image=s720',
	)
})

test('Google resizing never rewrites query parameters or fragments', () => {
	const base = 'https://lh3.googleusercontent.com/image'
	assert.equal(youtube(`${base}?size=w120-h120`), `${base}?size=w120-h120`)
	assert.equal(
		youtube(`${base}=s120-rj?size=w120-h120#s=s120`),
		`${base}=s720-rj?size=w120-h120#s=s120`,
	)
})
