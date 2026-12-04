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
			name.startsWith('@/')
				? load(
						fileURLToPath(
							new URL(`../../../${name.slice(2)}.ts`, import.meta.url),
						),
					)
				: require(name),
	})
	modules.set(file, module.exports)

	return module.exports
}

const { classifyVocalContent, interleaveTracks } = load(
	fileURLToPath(new URL('../classifier.ts', import.meta.url)),
)

const { toUnifiedBilibiliTrack, toUnifiedYouTubeTrack } = load(
	fileURLToPath(new URL('../types.ts', import.meta.url)),
)

const { VV_DISCOVER_TAGS, getVVDiscoverTag, getVVDiscoverTags } = load(
	fileURLToPath(new URL('../catalog.ts', import.meta.url)),
)

test('Chinese vocalists, engines and V·U region hints are recognized', () => {
	for (const name of [
		'洛天依',
		'Luo Tianyi',
		'Yuezheng Ling',
		'Yanhe',
		'Xingchen',
		'Stardust',
		'星尘',
		'乐正绫',
		'诗岸',
		'言和',
		'海伊',
		'五维介质',
		'Vsinger',
		'ACE虚拟歌姬',
		'Synthesizer V 中文',
		'X Studio',
		'中术力口',
		'翻调',
		'本家',
	]) {
		const result = classifyVocalContent({ title: `${name} 原创曲` })
		assert.equal(result.scene, 'cn_vocaloid', name)
		assert(result.score >= 65)
		assert(result.badges.includes('中V'))
		assert.equal(result.isNoise, false)
	}

	for (const hint of [
		{ tid: 30 },
		{ tid_v2: 2022 },
		{ tname: 'VOCALOID·UTAU' },
	])
		assert.equal(
			classifyVocalContent({ title: '新曲', ...hint }).scene,
			'cn_vocaloid',
		)
})

test('Japanese vocalists, producers, engines and metadata tags are recognized', () => {
	for (const name of [
		'初音ミク',
		'Megurine Luka',
		'Megurine',
		'巡音ルカ',
		'巡音流歌',
		'Kagamine Rin',
		'Kagamine Len',
		'KAITO',
		'MEIKO',
		'GUMI',
		'Kasane Teto',
		'初音未来',
		'重音テト',
		'可不',
		'KAFU',
		'鏡音リン',
		'鏡音レン',
		'ボカロ',
		'DECO*27',
		'ピノキオピー',
		'稲葉曇',
		'Kanaria',
		'UTAU',
		'CeVIO',
		'Project SEKAI',
		'Kikuo',
		'いよわ',
	]) {
		const result = classifyVocalContent({ title: '新曲', tags: [name] })
		assert.equal(result.scene, 'jp_vocaloid', name)
		assert(result.badges.includes('日V'))
	}

	assert.equal(
		classifyVocalContent({ title: '新曲', artistName: 'DECO*27', tid: 30 })
			.scene,
		'jp_vocaloid',
	)
	assert.equal(
		classifyVocalContent({ title: '洛天依 VOCALOID' }).scene,
		'cn_vocaloid',
	)
})

test('anime OP, ED and OST use word boundaries and recognize artists', () => {
	for (const title of [
		'作品 OP',
		'ED Theme',
		'Anime OST',
		'アニメ 主題歌',
		'番剧剧伴 动漫',
		'TV Size',
		'LiSA',
		'Aimer',
		'YOASOBI',
		'澤野弘之',
		'結束バンド',
		'Ave Mujica',
		'MyGO',
	]) {
		const result = classifyVocalContent({ title })
		assert.equal(result.scene, 'anime', title)
		assert(result.badges.includes('动漫'))
	}

	for (const title of ['shopping', 'edited video', 'postcard', '普通标题'])
		assert.equal(classifyVocalContent({ title }).scene, 'other')
})

test('noise is flagged even if vocalist metadata matches; music performances remain valid', () => {
	for (const title of [
		'雑談',
		'杂谈 直播回放',
		'生配信',
		'教程 教学',
		'开箱 unboxing',
		'reaction',
		'tutorial',
		'making of',
		'告知',
		'#shorts',
	]) {
		const result = classifyVocalContent({ title: `初音ミク ${title}` })
		assert.equal(result.isNoise, true, title)
		assert.equal(result.score, 0)
	}

	for (const mediaKind of ['short', 'live'])
		assert.equal(
			classifyVocalContent({ title: '新曲', mediaKind }).isNoise,
			true,
		)
	assert.equal(
		classifyVocalContent({ title: '初音ミク', duration: 901 }).isNoise,
		true,
	)
	assert.equal(
		classifyVocalContent({ title: '初音ミク Full Album', duration: 3600 })
			.isNoise,
		false,
	)
	assert.equal(
		classifyVocalContent({ title: '初音ミク Live at Tokyo 音乐会' }).isNoise,
		false,
	)
	assert.equal(
		classifyVocalContent({
			title: '可不 新曲',
			mediaKind: 'mv',
		}).badges.includes('MV'),
		true,
	)
})

const track = (source, id, title = id) => ({
	uniqueKey: `${source}::${id}`,
	source,
	title,
	artistName: 'Artist',
	coverUrl: null,
	duration: 180,
	scene: 'other',
	score: 20,
	badges: [],
})

const keys = (tracks) => Array.from(tracks, (item) => item.uniqueKey)

test('stable dual-source interleaving respects ratio and exhausted/empty inputs', () => {
	const b = ['b1', 'b2', 'b3'].map((id) => track('bilibili', id))
	const y = ['y1', 'y2'].map((id) => track('youtube', id))
	assert.deepEqual(keys(interleaveTracks(b, y)), [
		'bilibili::b1',
		'youtube::y1',
		'bilibili::b2',
		'youtube::y2',
		'bilibili::b3',
	])
	assert.deepEqual(keys(interleaveTracks(b, y, 2)), [
		'bilibili::b1',
		'bilibili::b2',
		'youtube::y1',
		'bilibili::b3',
		'youtube::y2',
	])
	assert.deepEqual(keys(interleaveTracks([], y)), keys(y))
	assert.deepEqual(keys(interleaveTracks(b, [])), keys(b))
	assert.deepEqual(keys(interleaveTracks([], [])), [])
	assert.deepEqual(
		keys(interleaveTracks(b, y, NaN)),
		keys(interleaveTracks(b, y)),
	)
	assert.deepEqual(
		keys(interleaveTracks(b, y, 0)),
		keys(interleaveTracks(b, y)),
	)
	assert.equal(b.length, 3)
})

test('unique keys and normalized cross-source titles deduplicate without dropping all empty titles', () => {
	const b = [
		track('bilibili', '1', '【洛天依原创】权御天下 (Official MV)'),
		track('bilibili', '1', '另一个标题'),
		track('bilibili', '3', ''),
		track('bilibili', '4', 'Song!'),
	]

	const y = [
		track('youtube', '1', '权御天下'),
		track('youtube', '2', '[4K] Ｓｏｎｇ Official Music Video'),
		track('youtube', '3', ''),
		track('youtube', '4', '新曲'),
	]

	const result = interleaveTracks(b, y)
	assert.equal(result.length, 5)
	assert.equal(
		result.filter((item) => item.title.includes('权御天下')).length,
		1,
	)
	assert.equal(result.filter((item) => item.title === '').length, 2)
})

test('source adapters preserve remote metadata and queue identities including multipart cid', () => {
	const b = {
		...track('bilibili', 'BV1::123', '洛天依 原创'),
		artist: { name: 'UP', remoteId: '42', avatarUrl: 'https://avatar' },
		bilibiliMetadata: { bvid: 'BV1', cid: 123, isMultiPage: true },
	}

	const unifiedB = toUnifiedBilibiliTrack(b, { tid: 30 })
	assert.equal(unifiedB.uniqueKey, 'bilibili::BV1::123')
	assert.equal(unifiedB.bilibiliTrack, b)
	assert.equal(unifiedB.artistId, '42')
	assert.equal(unifiedB.scene, 'cn_vocaloid')

	const song = {
		videoId: 'MTXs3LIAE24',
		title: '初音ミク MV',
		artistName: 'DECO*27',
		artistUrl: 'https://youtube.com/channel/UCabc',
		coverUrl: null,
		duration: 180,
		kind: 'song',
		mediaKind: 'mv',
		viewCountText: '1万次观看',
	}

	const unifiedY = toUnifiedYouTubeTrack(song)
	assert.equal(unifiedY.uniqueKey, 'youtube::MTXs3LIAE24')
	assert.equal(unifiedY.artistId, 'UCabc')
	assert.equal(unifiedY.youtubeSong, song)
	assert.equal(unifiedY.viewCountText, '1万次观看')
	assert(unifiedY.badges.includes('MV'))
})

test('catalog contains all approved singers and genres with source-specific queries', () => {
	assert.equal(VV_DISCOVER_TAGS.length, 12)
	assert.equal(new Set(VV_DISCOVER_TAGS.map((tag) => tag.id)).size, 12)
	assert.equal(getVVDiscoverTag('miku').accentColor, '#39C5BB')
	assert.equal(getVVDiscoverTag('missing'), undefined)
	assert.equal(getVVDiscoverTags('cn_vocaloid').length, 5)
	assert.equal(getVVDiscoverTags('jp_vocaloid').length, 5)
	assert.equal(getVVDiscoverTags('anime').length, 2)
	assert(
		VV_DISCOVER_TAGS.every(
			(tag) => tag.bilibiliQuery && tag.youtubeQuery && tag.subtitle,
		),
	)
})

test('collaborator aliases classify real song titles without substring false positives', () => {
	assert.equal(
		classifyVocalContent({
			title: 'どりーみんチュチュ (合作音乐人：Megurine Luka)',
		}).scene,
		'jp_vocaloid',
	)

	for (const title of [
		'Yanhello',
		'Stardusty',
		'Meguriner',
		'Kagamine Ringtone',
	]) {
		assert.equal(classifyVocalContent({ title }).scene, 'other', title)
	}
})
