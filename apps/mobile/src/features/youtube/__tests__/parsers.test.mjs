import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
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

	assert.equal(result.shelves.length, 1)
	assert.equal(result.shelves[0].title, '为你精选')
	assert.equal(result.shelves[0].items.length, 3)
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

test('shelves retain more endpoints, chips and deduplicated flat items without menu/header pollution', () => {
	const result = browse({
		contents: {
			sectionListRenderer: {
				header: {
					chipCloudRenderer: {
						chips: [
							{
								chipCloudChipRenderer: {
									text: title('日V'),
									isSelected: true,
									navigationEndpoint: {
										browseEndpoint: {
											browseId: 'FEmusic_home',
											params: 'vocaloid',
										},
									},
								},
							},
							{ chipCloudChipRenderer: { text: title('不能导航') } },
						],
					},
				},
				contents: [
					{
						musicShelfRenderer: {
							title: title('歌曲'),
							contents: [{ musicResponsiveListItemRenderer: song() }],
							bottomEndpoint: {
								browseEndpoint: { browseId: 'UCmore', params: 'songs' },
							},
							continuations: [
								{ nextContinuationData: { continuation: 'songs-next' } },
							],
						},
					},
					{
						musicCarouselShelfRenderer: {
							header: {
								musicCarouselShelfBasicHeaderRenderer: {
									title: title('MV'),
									moreContentButton: {
										buttonRenderer: {
											navigationEndpoint: {
												browseEndpoint: {
													browseId: 'UCvideos',
													params: 'videos',
												},
											},
										},
									},
								},
							},
							contents: [{ musicTwoRowItemRenderer: song() }],
						},
					},
				],
			},
		},
		header: { videoRenderer: song('ignoredHead') },
		menu: { videoRenderer: song('ignoredMenu') },
	})

	assert.equal(result.items.length, 1)
	assert.equal(result.shelves.length, 2)
	assert.equal(result.shelves[0].moreBrowseId, 'UCmore')
	assert.equal(result.shelves[0].moreParams, 'songs')
	assert.equal(result.shelves[1].moreBrowseId, 'UCvideos')
	assert.equal(result.shelves[1].items.length, 1)
	assert.equal(result.chips.length, 1)
	assert.equal(result.chips[0].label, '日V')
	assert.equal(result.chips[0].params, 'vocaloid')
	assert.equal(result.chips[0].selected, true)
	assert.equal(result.continuation, 'songs-next')
})

test('relative time parses Chinese, Japanese and English deterministically', () => {
	const now = 1800000000000

	for (const [label, seconds] of [
		['2小时前', 7200],
		['3日前', 259200],
		['5 days ago', 432000],
		['2 weeks ago', 1209600],
		['1个月前', 2592000],
		['1 year ago', 31536000],
		['Streamed 2 days ago', 172800],
		['3時間前', 10800],
		['2週間前', 1209600],
		['1か月前', 2592000],
		['4分前', 240],
		['10 seconds ago', 10],
		['首播于 2 小時前', 7200],
		['1 個月前', 2592000],
	])
		assert.equal(
			parser.parseRelativeTimeToMs(label, now),
			now - seconds * 1000,
			label,
		)

	for (const label of ['', 'yesterday', '未知', '2026-01-01'])
		assert.equal(parser.parseRelativeTimeToMs(label, now), undefined)
})

test('all upload renderers preserve channel, secure largest avatar, publication and views', () => {
	for (const renderer of [
		'videoRenderer',
		'gridVideoRenderer',
		'musicResponsiveListItemRenderer',
		'musicTwoRowItemRenderer',
	]) {
		const row = {
			...song(),
			publishedTimeText: { simpleText: '2小时前' },
			shortViewCountText: title('1.2万次观看'),
			channelThumbnailSupportedRenderers: {
				channelThumbnailWithLinkRenderer: {
					thumbnail: {
						thumbnails: [
							{ url: 'https://example.com/large.jpg', width: 200 },
							{ url: 'http://example.com/insecure.jpg', width: 400 },
							{ url: 'https://example.com/small.jpg', width: 40 },
						],
					},
				},
			},
		}

		const item = browse({ contents: [{ [renderer]: row }] }).items[0]
		assert.equal(item.artistChannelId, 'UCartist')
		assert.equal(item.artistAvatarUrl, 'https://example.com/large.jpg')
		assert.equal(item.publishedTimeText, '2小时前')
		assert(Math.abs(item.publishedAtEstimate - (Date.now() - 7200000)) < 3000)
		assert.equal(item.viewCountText, '1.2万次观看')
	}

	const row = {
		...song(),
		subtitle: title('MV • 2 days ago • 42 views'),
		longBylineText: song().subtitle,
		avatar: {
			decoratedAvatarViewModel: {
				avatar: {
					avatarViewModel: {
						image: {
							sources: [{ url: 'https://example.com/avatar.jpg', width: 120 }],
						},
					},
				},
			},
		},
	}

	const item = browse({ contents: { videoRenderer: row } }).items[0]
	assert.equal(item.artistName, 'DECO*27')
	assert.equal(item.artistChannelId, 'UCartist')
	assert.equal(item.artistAvatarUrl, 'https://example.com/avatar.jpg')
	assert.equal(item.viewCountText, '42 views')
	assert.equal(item.publishedTimeText, '2 days ago')
})

const parse = (row, renderer = 'musicTwoRowItemRenderer') =>
	browse({ contents: { [renderer]: row } }).items[0]

test('media kinds distinguish audio, MV, Shorts and live broadcasts', () => {
	const typed = (type) => ({
		...song(),
		navigationEndpoint: {
			watchEndpoint: {
				videoId: 'MTXs3LIAE24',
				watchEndpointMusicSupportedConfigs: {
					watchEndpointMusicConfig: { musicVideoType: type },
				},
			},
		},
	})

	assert.equal(parse(typed('MUSIC_VIDEO_TYPE_ATV')).mediaKind, 'song')
	assert.equal(parse(typed('MUSIC_VIDEO_TYPE_OMV')).mediaKind, 'mv')
	assert.equal(parse(typed('MUSIC_VIDEO_TYPE_UGC')).mediaKind, 'mv')
	assert.equal(
		parse({ ...song(), lengthText: title('1:05') }, 'videoRenderer').mediaKind,
		'short',
	)
	assert.equal(
		parse({ ...song(), subtitle: title('Artist'), lengthText: title('0:40') })
			.mediaKind,
		'song',
	)
	assert.equal(
		parse({
			...song(),
			title: title('新曲 #shorts'),
			lengthText: title('0:30'),
		}).mediaKind,
		'short',
	)
	assert.equal(
		parse({
			...song(),
			navigationEndpoint: { reelWatchEndpoint: { videoId: 'MTXs3LIAE24' } },
		}).mediaKind,
		'short',
	)
	assert.equal(
		parse({ ...song(), badges: [{ metadataBadgeRenderer: { label: 'LIVE' } }] })
			.mediaKind,
		'live',
	)
	assert.equal(
		parse({ ...song(), title: title('初音ミク 生配信') }).mediaKind,
		'live',
	)
	assert.equal(
		parse({ ...song(), lengthText: title('1:06') }, 'gridVideoRenderer')
			.mediaKind,
		'mv',
	)
})

test('noise filtering is independent of subscription matching and can be disabled', () => {
	const base = browse({ contents: { musicTwoRowItemRenderer: song() } })
		.items[0]

	const whitelist = { ids: new Set(['UCartist']), names: new Set() }

	for (const patch of [
		{ mediaKind: 'short' },
		{ mediaKind: 'live' },
		{ title: '新曲 #shorts' },
		{ title: '雑談' },
		{ title: 'making of' },
		{ title: 'Livestream archive' },
		{ title: '配信アーカイブ' },
		{ title: 'reaction tutorial 教学 乐评 饭拍' },
		{ duration: 901 },
	]) {
		const item = { ...base, ...patch }
		assert.equal(parser.isCleanMusicUpload(item), false)
		assert.equal(parser.isCleanMusicUpload(item, { filterNoise: false }), true)
		assert.equal(parser.isSubscribedMusicUpload(item, whitelist), false)
	}

	assert.equal(
		parser.isCleanMusicUpload({ ...base, title: 'Full Album', duration: 3600 }),
		true,
	)
	assert.equal(parser.isCleanMusicUpload(base), true)
	assert.equal(
		parser.isSubscribedMusicUpload(
			{ ...base, artistChannelId: undefined, artistUrl: '' },
			{ ids: new Set(), names: new Set(['deco*27']) },
		),
		true,
	)
})

test('radio playlist panels preserve playable queue entries and both continuation shapes', () => {
	for (const continuationType of [
		'nextRadioContinuationData',
		'nextContinuationData',
	]) {
		const result = parser.parseYouTubeRadioPage(
			schema.youtubeResponseSchema.assert({
				contents: {
					singleColumnMusicWatchNextResultsRenderer: {
						tabbedRenderer: {
							watchNextTabbedResultsRenderer: {
								tabs: [
									{
										tabRenderer: {
											content: {
												musicQueueRenderer: {
													content: {
														playlistPanelRenderer: {
															contents: [
																{
																	playlistPanelVideoRenderer: {
																		...song(),
																		videoId: 'MTXs3LIAE24',
																		longBylineText: song().subtitle,
																	},
																},
																{
																	playlistPanelVideoRenderer: {
																		...song('12345678901'),
																		isPlayable: false,
																	},
																},
															],
															continuations: [
																{
																	[continuationType]: {
																		continuation: 'radio-next',
																	},
																},
															],
														},
													},
												},
											},
										},
									},
								],
							},
						},
					},
				},
			}),
		)

		assert.equal(result.items.length, 1)
		assert.equal(result.items[0].videoId, 'MTXs3LIAE24')
		assert.equal(result.items[0].duration, 162)
		assert.equal(result.continuation, 'radio-next')
	}

	const page = parser.parseYouTubeRadioPage(
		schema.youtubeResponseSchema.assert({
			continuationContents: {
				playlistPanelContinuation: {
					contents: [{ playlistPanelVideoRenderer: song() }],
					continuations: [
						{ nextRadioContinuationData: { continuation: 'more' } },
					],
				},
			},
		}),
	)

	assert.equal(page.items.length, 1)
	assert.equal(page.continuation, 'more')
})

test('rich WEB_REMIX search preserves song, artist and album top results plus typed shelves', () => {
	for (const [kind, endpoint] of [
		['song', { watchEndpoint: { videoId: 'MTXs3LIAE24' } }],
		['artist', { browseEndpoint: { browseId: 'UCtop' } }],
		['album', { browseEndpoint: { browseId: 'MPREtop' } }],
	]) {
		const result = parser.parseYouTubeSearchPage(
			schema.youtubeResponseSchema.assert({
				contents: {
					sectionListRenderer: {
						contents: [
							{
								musicCardShelfRenderer: {
									...song(),
									navigationEndpoint: endpoint,
									header: {
										musicCardShelfHeaderBasicRenderer: {
											title: title('最佳匹配'),
										},
									},
									contents: [
										{ musicResponsiveListItemRenderer: song('12345678901') },
									],
								},
							},
							{
								musicShelfRenderer: {
									title: title('歌单'),
									contents: [
										{
											musicResponsiveListItemRenderer: {
												title: title('Vocaloid'),
												navigationEndpoint: {
													browseEndpoint: { browseId: 'VLplaylist' },
												},
											},
										},
									],
								},
							},
						],
					},
				},
			}),
		)

		assert.equal(result.shelves.length, 2)
		assert.equal(result.shelves[0].title, '最佳匹配')
		assert.equal(result.shelves[0].items[0].kind, kind)
		assert.equal(result.shelves[1].items[0].kind, 'playlist')
		assert.equal(result.items.length, 3)
	}
})

const realHomeFixture = fileURLToPath(
	new URL(
		'../../../../../../.tmp/youtube-account-public-home.json',
		import.meta.url,
	),
)

test(
	'real account home fixture retains populated shelves and navigable chips',
	{ skip: !existsSync(realHomeFixture) },
	() => {
		const result = browse(JSON.parse(readFileSync(realHomeFixture, 'utf8')))
		assert(result.shelves.length > 0)
		assert(
			result.shelves.some((shelf) => shelf.title && shelf.items.length > 0),
		)
		assert(result.chips.length > 0)
		assert(result.chips.every((chip) => chip.label && chip.browseId))
	},
)
