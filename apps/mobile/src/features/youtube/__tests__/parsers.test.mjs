import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

import ts from 'typescript'

import { plain, tsModuleLoader } from '../../../test/loadTsModule.mjs'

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
		require: (name) => {
			if (name.startsWith('@/'))
				return load(
					fileURLToPath(
						new URL(`../../../${name.slice(2)}.ts`, import.meta.url),
					),
				)

			return name.startsWith('.')
				? load(fileURLToPath(new URL(`${name}.ts`, `file://${file}`)))
				: require(name)
		},
	})
	modules.set(file, module.exports)

	return module.exports
}

const parser = load(fileURLToPath(new URL('../parsers.ts', import.meta.url)))
const schema = load(fileURLToPath(new URL('../schema.ts', import.meta.url)))

const decode = (response) =>
	schema.parseYouTubeResponse(JSON.stringify(response))

const browse = (response) => parser.parseYouTubeBrowsePage(decode(response))

const title = (text) => ({ runs: [{ text }] })

test('playlist edits detect failed duplicate dialogs and localized duplicate messages', () => {
	for (const payload of [
		{ actions: [{ confirmDialogRenderer: {} }] },
		{ actions: [{ confirmDialogEndpoint: {} }] },
		{ alerts: [{ text: title('此视频已添加到该播放列表中') }] },
		{ alerts: [{ text: title('This video was already added') }] },
		{
			actions: [
				{ addToToastAction: { text: title('This video was already added') } },
			],
		},
	]) {
		const result = parser.parsePlaylistEditResult(
			decode({ status: 'STATUS_FAILED', ...payload }),
		)

		assert.equal(result.status, 'duplicate')
	}
})

test('playlist edits accept explicit status, video result data, and success toasts', () => {
	for (const response of [
		{ status: 'STATUS_SUCCEEDED' },
		{ playlistEditResults: [{ playlistEditVideoAddedResultData: {} }] },
		{ actions: [{ addToToastAction: { text: title('已添加到播放列表') } }] },
	])
		assert.equal(
			parser.parsePlaylistEditResult(decode(response)).status,
			'added',
		)
})

test('playlist edit errors take precedence over a success toast', () => {
	const actions = [{ addToToastAction: {} }]

	for (const { response, message } of [
		{
			response: { error: { message: 'Permission denied' } },
			message: /编辑权限/,
		},
		{
			response: { alerts: [{ text: title('Sign in to continue') }] },
			message: /重新登录/,
		},
		{ response: { error: { code: 403 } }, message: /编辑权限/ },
		{ response: { error: { status: 'UNAUTHENTICATED' } }, message: /重新登录/ },
		{ response: { error: { message: '请求失败' } }, message: /未能添加/ },
		{ response: { status: 'STATUS_FAILED' }, message: /未能添加/ },
		{
			response: { alerts: [{ alertRenderer: { type: 'ERROR' } }] },
			message: /未能添加/,
		},
	])
		assert.throws(
			() => parser.parsePlaylistEditResult(decode({ actions, ...response })),
			message,
		)
})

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

test('playlist ownership accepts editor and delete endpoints only for the matching playlist ID', () => {
	for (const endpoint of ['playlistEditorEndpoint', 'deletePlaylistEndpoint']) {
		for (const playlistId of ['PLmine', 'PLother', undefined]) {
			const result = browse({
				contents: [
					{
						musicTwoRowItemRenderer: {
							title: title('My Playlist'),
							navigationEndpoint: { browseEndpoint: { browseId: 'VLPLmine' } },
							menu: {
								menuRenderer: {
									items: [
										{
											menuNavigationItemRenderer: {
												navigationEndpoint: { [endpoint]: { playlistId } },
											},
										},
									],
								},
							},
						},
					},
				],
			})

			assert.equal(result.items.length, 1)
			assert.equal(
				result.items[0].owned,
				playlistId === 'PLmine',
				`${endpoint}: ${playlistId}`,
			)
		}
	}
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
			decode({
				header: { play: { playlistId: 'OLAK5uy_album' } },
			}),
		),
		'OLAK5uy_album',
	)
})

test('response boundary checks only the parsed root and preserves nested JSON', () => {
	for (const value of [null, [], ['renderer'], true, 1, 'sign in'])
		assert.throws(() => decode(value), {
			name: 'TypeError',
			message: 'YouTube Music 响应必须为 JSON 对象',
		})

	assert.throws(() => schema.parseYouTubeResponse('<html>sign in</html>'))
	const response = { contents: [{ renderer: { value: null, enabled: true } }] }

	assert.equal(JSON.stringify(decode(response)), JSON.stringify(response))

	const unvisited = new Proxy(response, {
		ownKeys() {
			assert.fail('root validation must not enumerate renderer descendants')
		},
		get() {
			assert.fail('root validation must not read renderer descendants')
		},
	})

	assert.equal(schema.isYouTubeResponse(unvisited), true)
})

test('renderer parsing traverses nested response objects a bounded number of times', () => {
	let enumerations = 0
	let response = { musicTwoRowItemRenderer: song() }
	const depth = 200

	for (let index = 0; index < depth; index++)
		response = new Proxy(
			{ nested: response },
			{
				ownKeys(target) {
					enumerations++

					return Object.keys(target)
				},
			},
		)

	const result = parser.parseYouTubeBrowsePage(response)

	assert.equal(result.items.length, 1)
	assert.equal(result.items[0].artistName, 'DECO*27')
	assert(
		enumerations < depth * 10,
		`unexpected subtree rescans: ${enumerations}`,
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

test('artist fallback skips localized type labels, durations, counts and dates', () => {
	for (const [subtitle, artistName] of [
		['歌曲 • 洛天依 • 04:07', '洛天依'],
		['Song • Kasane Teto • 3:28', 'Kasane Teto'],
		['歌曲 • Kasane Teto • 123万次播放', 'Kasane Teto'],
		['VIDEO · 42 views · 2026年 · 2 days ago · 初音未来', '初音未来'],
		['专辑 • - • — • , • 、 • 每月听众 123万 • 洛天依', '洛天依'],
		['Playlist • 3,200 subscribers • 1 year ago • DECO*27', 'DECO*27'],
		['Song • Songbirds • 3:28', 'Songbirds'],
		['曲・初音ミク・04:07', '初音ミク'],
		['曲 ・ 04:07', ''],
		['歌曲 • 播放次数：1万 • 04:07', ''],
		['歌曲 • 播放次數：1萬 • 洛天依 • 04:07', '洛天依'],
		['MV • 2026 • 3:28', ''],
		['歌曲 • 2026年 • 3:28 • 42 plays • 3日前', ''],
	]) {
		for (const node of [subtitle, title(subtitle), { simpleText: subtitle }])
			assert.equal(parse({ ...song(), subtitle: node }).artistName, artistName)
	}

	for (const label of [
		'歌曲',
		'视频',
		'单曲',
		'专辑',
		'播放列表',
		'音乐人',
		'歌手',
		'艺人',
		'播客',
		'Song',
		'Video',
		'Single',
		'Album',
		'EP',
		'Playlist',
		'Artist',
		'Podcast',
		'曲',
		'動画',
		'シングル',
		'アルバム',
		'プレイリスト',
	])
		assert.equal(
			parse({ ...song(), subtitle: title(`${label} • 洛天依 • 04:07`) })
				.artistName,
			'洛天依',
			label,
		)
})

test('artist extraction prioritizes channel runs, then owner and short byline', () => {
	assert.equal(
		parse({
			...song(),
			ownerText: title('Owner'),
			shortBylineText: title('Byline'),
		}).artistName,
		'DECO*27',
	)
	const row = { ...song(), subtitle: title('歌曲 • 洛天依 • 04:07') }

	assert.equal(parse({ ...row, ownerText: title('Owner') }).artistName, 'Owner')
	assert.equal(
		parse({ ...row, ownerText: title(''), shortBylineText: title('Byline') })
			.artistName,
		'Byline',
	)
	assert.equal(
		parse({
			...row,
			subtitle: {
				runs: [
					{ text: '歌曲' },
					{ text: ' • ' },
					{ text: '洛天依' },
					{ text: ' • ' },
					{ text: '04:07' },
				],
			},
		}).artistName,
		'洛天依',
	)
})

test('artist fallback reads metadata runs without bullets and preserves adjacent name fragments', () => {
	for (const [fragments, artistName] of [
		[['歌曲', ' ', '洛天依'], '洛天依'],
		[['Song', ' ', 'Kasane ', 'Teto', ' ', '3:28'], 'Kasane Teto'],
		[['Kasane ', 'Teto'], 'Kasane Teto'],
		[['歌曲', ' ', '42 plays', ' ', '2026年', ' ', '洛天依'], '洛天依'],
		[['歌曲', ' ', '42 plays', ' ', '2026年'], ''],
		[['歌曲', ' • ', 'Kasane ', 'Teto', ' • ', '3:28'], 'Kasane Teto'],
	])
		assert.equal(
			parse({
				...song(),
				subtitle: { runs: fragments.map((text) => ({ text })) },
			}).artistName,
			artistName,
			fragments.join('|'),
		)
})

test('artist extraction reads long bylines and later flex columns without channel links', () => {
	const row = { ...song(), subtitle: title('歌曲 • 04:07') }

	assert.equal(
		parse({ ...row, longBylineText: title('曲・洛天依・04:07') }).artistName,
		'洛天依',
	)
	assert.equal(
		parse({
			...row,
			longBylineText: title('洛天依'),
			shortBylineText: title('Short byline'),
		}).artistName,
		'Short byline',
	)

	for (const artistColumn of [2, 3]) {
		const columns = [title('心印'), title('歌曲 • 04:07'), title('2026')]
		columns[artistColumn] = title('曲・洛天依')

		const item = parse(
			{
				playlistItemData: { videoId: 'MTXs3LIAE24' },
				flexColumns: columns.map((text) => ({
					musicResponsiveListItemFlexColumnRenderer: { text },
				})),
			},
			'musicResponsiveListItemRenderer',
		)

		assert.equal(item.artistName, '洛天依')
	}
})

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
			decode({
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
		decode({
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

test('radio wrappers only contribute their primary playable song', () => {
	const page = parser.parseYouTubeRadioPage({
		playlistPanelRenderer: {
			contents: [
				{
					playlistPanelVideoWrapperRenderer: {
						primaryRenderer: { playlistPanelVideoRenderer: song() },
						counterpart: [
							{
								counterpartRenderer: {
									playlistPanelVideoRenderer: song('12345678901'),
								},
							},
						],
					},
				},
			],
		},
	})

	assert.deepEqual(
		Array.from(page.items, (item) => item.videoId),
		['MTXs3LIAE24'],
	)
})

test('radio sends initial params and follows a seed-only automix playlist', async () => {
	const videoId = 'MTXs3LIAE24'
	const recommendationId = '12345678901'
	const endpoint = { playlistId: 'RDAMPLautomix', params: 'automix-params' }

	const preview = {
		automixPreviewVideoRenderer: {
			content: {
				automixPlaylistVideoRenderer: {
					navigationEndpoint: { watchPlaylistEndpoint: endpoint },
				},
			},
		},
	}

	const initial = {
		playlistPanelRenderer: {
			contents: [{ playlistPanelVideoRenderer: song() }, preview],
		},
	}

	const calls = []

	const loadApi = tsModuleLoader({
		'@bbplayer/orpheus': {
			Orpheus: {
				requestYouTubeMusicJson: async (name, json) => {
					assert.equal(name, 'next')
					calls.push(JSON.parse(json))

					return JSON.stringify(
						calls.length === 2
							? {
									playlistPanelRenderer: {
										contents: [
											{ playlistPanelVideoRenderer: song(recommendationId) },
											preview,
										],
										continuations: [
											{ nextRadioContinuationData: { continuation: 'more' } },
										],
									},
								}
							: initial,
					)
				},
			},
		},
		'react-native': { Platform: { OS: 'android' } },
	})

	const { getYouTubeRadio } = loadApi('features/youtube/api.ts')

	assert.deepEqual(plain(parser.extractYouTubeRadioAutomix(initial)), endpoint)
	assert.equal(parser.extractYouTubeRadioAutomix({}), null)

	const page = await getYouTubeRadio(videoId, null)
	assert.deepEqual(
		Array.from(page.items, (item) => item.videoId),
		[recommendationId],
	)
	assert.equal(page.continuation, 'more')
	await getYouTubeRadio(videoId, page.continuation)
	assert.deepEqual(calls, [
		{
			videoId,
			playlistId: `RDAMVM${videoId}`,
			params: 'wAEB',
			isAudioOnly: true,
			enablePersistentPlaylistPanel: true,
		},
		{ ...endpoint, isAudioOnly: true, enablePersistentPlaylistPanel: true },
		{
			videoId,
			playlistId: `RDAMVM${videoId}`,
			continuation: 'more',
			isAudioOnly: true,
			enablePersistentPlaylistPanel: true,
		},
	])
})

test('rich WEB_REMIX search preserves song, artist and album top results plus typed shelves', () => {
	for (const [kind, endpoint] of [
		['song', { watchEndpoint: { videoId: 'MTXs3LIAE24' } }],
		['artist', { browseEndpoint: { browseId: 'UCtop' } }],
		['album', { browseEndpoint: { browseId: 'MPREtop' } }],
	]) {
		const result = parser.parseYouTubeSearchPage(
			decode({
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

const missingArtist = (name, id) => ({
	musicResponsiveListItemRenderer: {
		playlistItemData: { videoId: id },
		flexColumns: [name, '歌曲 • 04:07', '播放次数：1万'].map((value) => ({
			musicResponsiveListItemFlexColumnRenderer: { text: title(value) },
		})),
	},
})

test('artist card shelves fill omitted song artists without overwriting metadata or leaking to other shelves', () => {
	for (const topId of ['UCluotianyi', 'MPREalbum', 'VLplaylist']) {
		const result = browse({
			contents: [
				{
					musicCardShelfRenderer: {
						title: title('洛天依'),
						navigationEndpoint: { browseEndpoint: { browseId: topId } },
						contents: [
							missingArtist('心印', 'aaaaaaaaaaa'),
							missingArtist('致热爱飞行的你', 'bbbbbbbbbbb'),
							missingArtist('小王国', 'ccccccccccc'),
							{ musicResponsiveListItemRenderer: song('ddddddddddd') },
							{
								musicResponsiveListItemRenderer: {
									...missingArtist('已有频道', 'eeeeeeeeeee')
										.musicResponsiveListItemRenderer,
									ownerText: {
										runs: [
											{
												text: '',
												navigationEndpoint: {
													browseEndpoint: { browseId: 'UCexisting' },
												},
											},
										],
									},
								},
							},
						],
					},
				},
				{
					musicShelfRenderer: {
						title: title('其他歌曲'),
						contents: [missingArtist('无歌手', 'fffffffffff')],
					},
				},
			],
		})

		for (const items of [result.items, result.shelves[0].items]) {
			for (const name of ['心印', '致热爱飞行的你', '小王国']) {
				const item = items.find((candidate) => candidate.title === name)
				const isArtist = topId === 'UCluotianyi'
				assert.equal(item.artistName, isArtist ? '洛天依' : '')
				assert.equal(item.artistChannelId, isArtist ? topId : undefined)
				assert.equal(
					item.artistUrl,
					isArtist ? `https://www.youtube.com/channel/${topId}` : '',
				)
			}

			const existing = items.find((item) => item.videoId === 'ddddddddddd')
			assert.equal(existing.artistName, 'DECO*27')
			assert.equal(existing.artistChannelId, 'UCartist')
			assert.equal(
				existing.artistUrl,
				'https://www.youtube.com/channel/UCartist',
			)
			const channel = items.find((item) => item.videoId === 'eeeeeeeeeee')
			assert.equal(channel.artistName, topId === 'UCluotianyi' ? '洛天依' : '')
			assert.equal(channel.artistChannelId, 'UCexisting')
			assert.equal(
				channel.artistUrl,
				'https://www.youtube.com/channel/UCexisting',
			)
		}

		assert.equal(result.shelves[1].items[0].artistName, '')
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
