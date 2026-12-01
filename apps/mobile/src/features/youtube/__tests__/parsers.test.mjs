import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

import ts from 'typescript'

const require = createRequire(
	new URL('../../../../package.json', import.meta.url),
)

const modules = new Map()

function load(file) {
	if (modules.has(file)) return modules.get(file)
	const module = { exports: {} }

	const code = ts.transpileModule(readFileSync(file, 'utf8'), {
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ES2022,
		},
	}).outputText

	vm.runInNewContext(code, {
		module,
		exports: module.exports,
		require: (name) =>
			name.startsWith('.')
				? load(fileURLToPath(new URL(`${name}.ts`, `file://${file}`)))
				: require(name),
	})
	modules.set(file, module.exports)

	return module.exports
}

const parser = load(fileURLToPath(new URL('../parsers.ts', import.meta.url)))
const schema = load(fileURLToPath(new URL('../schema.ts', import.meta.url)))

const browse = (response) =>
	parser.parseYouTubeBrowsePage(schema.youtubeResponseSchema.assert(response))

const title = (text) => ({ runs: [{ text }] })

const song = (id = 'MTXs3LIAE24') => ({
	title: title('ラビットホール'),
	navigationEndpoint: { watchEndpoint: { videoId: id } },
	subtitle: {
		runs: [
			{
				text: 'DECO*27',
				navigationEndpoint: { browseEndpoint: { browseId: 'UCartist' } },
			},
			{ text: ' • 2:42' },
		],
	},
	thumbnailRenderer: {
		musicThumbnailRenderer: {
			thumbnail: { thumbnails: [{ url: 'https://example.com/cover.jpg' }] },
		},
	},
})

test('personal recommendations retain songs, albums and playlists with section labels', () => {
	const result = browse({
		contents: {
			sectionListRenderer: {
				contents: [
					{
						musicCarouselShelfRenderer: {
							header: {
								musicCarouselShelfBasicHeaderRenderer: {
									title: title('为你精选'),
								},
							},
							contents: [
								{ musicTwoRowItemRenderer: song() },
								{
									musicTwoRowItemRenderer: {
										title: title('专辑'),
										navigationEndpoint: {
											browseEndpoint: { browseId: 'MPREalbum' },
										},
									},
								},
								{
									musicTwoRowItemRenderer: {
										title: title('我的歌单'),
										navigationEndpoint: {
											browseEndpoint: { browseId: 'VLPLplaylist' },
										},
									},
								},
							],
							continuations: [
								{ nextContinuationData: { continuation: 'carousel-token' } },
							],
						},
					},
				],
				continuations: [
					{ nextContinuationData: { continuation: 'home-token' } },
				],
			},
		},
	})

	assert.equal(result.items.length, 3)
	assert.equal(result.items[0].videoId, 'MTXs3LIAE24')
	assert.equal(result.items[0].section, '为你精选')
	assert.equal(result.items[0].artistName, 'DECO*27')
	assert.equal(result.items[0].duration, 162)
	assert.equal(result.items[0].coverUrl, 'https://example.com/cover.jpg')
	assert.equal(result.items[1].kind, 'album')
	assert.equal(result.items[2].kind, 'playlist')
	assert.equal(result.continuation, 'home-token')
})

test('playlist rows parse fixed-column duration and skip unavailable songs and menu-only entries', () => {
	const row = {
		playlistItemData: { videoId: 'MTXs3LIAE24' },
		flexColumns: [
			{ musicResponsiveListItemFlexColumnRenderer: { text: title('曲目') } },
		],
		fixedColumns: [
			{
				musicResponsiveListItemFixedColumnRenderer: { text: title('1:02:03') },
			},
		],
	}

	const result = browse({
		contents: {
			musicPlaylistShelfRenderer: {
				contents: [
					{ musicResponsiveListItemRenderer: row },
					{ musicResponsiveListItemRenderer: { ...row, isPlayable: false } },
					{ menu: { musicTwoRowItemRenderer: song('12345678901') } },
					{
						continuationItemRenderer: {
							continuationEndpoint: {
								continuationCommand: { token: 'playlist-next' },
							},
						},
					},
				],
			},
		},
	})

	assert.equal(result.items.length, 1)
	assert.equal(result.items[0].duration, 3723)
	assert.equal(result.continuation, 'playlist-next')
})

test('subscription uploads are restricted to followed musicians', () => {
	const response = {
		onResponseReceivedActions: [
			{
				appendContinuationItemsAction: {
					continuationItems: [
						{
							richItemRenderer: {
								content: {
									videoRenderer: {
										videoId: 'MTXs3LIAE24',
										title: title('新曲 MV'),
										ownerText: {
											runs: [
												{
													text: 'DECO*27',
													navigationEndpoint: {
														browseEndpoint: { browseId: 'UCartist' },
													},
												},
											],
										},
										lengthText: title('3:21'),
									},
								},
							},
						},
					],
				},
			},
		],
	}

	const item = browse(response).items[0]
	const artists = { ids: new Set(['UCartist']), names: new Set() }
	assert.equal(item.duration, 201)
	assert.equal(parser.isSubscribedMusicUpload(item, artists), true)
	assert.equal(
		parser.isSubscribedMusicUpload(item, { ids: new Set(), names: new Set() }),
		false,
	)
	assert.equal(
		parser.isSubscribedMusicUpload(
			{ ...item, title: '制作メイキング interview' },
			artists,
		),
		false,
	)
})

test('artist library and response continuations remain navigable', () => {
	const result = browse({
		continuationContents: {
			gridContinuation: {
				items: [
					{
						musicTwoRowItemRenderer: {
							title: title('初音ミク'),
							navigationEndpoint: { browseEndpoint: { browseId: 'UCmiku' } },
						},
					},
				],
				continuations: [
					{ nextContinuationData: { continuation: 'artists-next' } },
				],
			},
		},
	})

	assert.equal(result.items[0].kind, 'artist')
	assert.equal(result.items[0].browseId, 'UCmiku')
	assert.equal(result.continuation, 'artists-next')
})

test('invalid API data fails at the boundary and album favorite IDs are decoded', () => {
	assert.throws(() => browse('<html>sign in</html>'))
	assert.equal(
		parser.albumPlaylistId(
			schema.youtubeResponseSchema.assert({
				header: { play: { playlistId: 'OLAK5uy_album' } },
			}),
		),
		'OLAK5uy_album',
	)
})

test(
	'live public home response contains navigable recommendations',
	{ skip: !process.env.BBPLAYER_YOUTUBE_PUBLIC_FIXTURE },
	() => {
		const result = browse(
			JSON.parse(
				readFileSync(process.env.BBPLAYER_YOUTUBE_PUBLIC_FIXTURE, 'utf8'),
			),
		)

		assert(result.items.length > 0)
		assert(
			result.items.some(
				(item) =>
					item.kind === 'song' ||
					item.kind === 'playlist' ||
					item.kind === 'album',
			),
		)
	},
)

test('account switching clears private responses and prevents late requests restoring them', async () => {
	const { QueryClient } = require('@tanstack/react-query')

	const { clearYouTubeCloudQueries } = load(
		fileURLToPath(new URL('../accountCache.ts', import.meta.url)),
	)

	const client = new QueryClient({
		defaultOptions: { queries: { retry: false } },
	})

	const prefix = ['youtube-music', 'account', 'old-account']
	client.setQueryData([...prefix, 'favorites'], ['private-song'])
	client.setQueryData(['bilibili', 'recommendations'], ['bili-song'])
	let finish

	const pending = client
		.fetchQuery({
			queryKey: [...prefix, 'recommendations'],
			queryFn: ({ signal }) => {
				assert.equal(signal.aborted, false)

				return new Promise((resolve) => {
					finish = resolve
				})
			},
		})
		.catch(() => undefined)

	await clearYouTubeCloudQueries(client)
	finish(['late-private-response'])
	await pending
	assert.equal(client.getQueryData([...prefix, 'favorites']), undefined)
	assert.equal(client.getQueryData([...prefix, 'recommendations']), undefined)
	assert.deepEqual(client.getQueryData(['bilibili', 'recommendations']), [
		'bili-song',
	])
	client.clear()
})
