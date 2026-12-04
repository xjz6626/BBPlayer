import assert from 'node:assert/strict'
import test from 'node:test'

import { tsModuleLoader, plain } from '../../../test/loadTsModule.mjs'

const load = tsModuleLoader()

const {
	extractMissingSingerTags: extract,
	parseYouTubePlayerTags: parse,
	VIRTUAL_SINGERS,
	stripTrailingFeatSuffix: strip,
} = load('features/vv/singerTags.ts')

const { classifyVocalContent } = load('features/vv/classifier.ts')

const names = (input) =>
	Array.from(extract({ title: '未标明演唱者', ...input }), (tag) => tag.name)

test('keywords, credits and alternate languages identify missing singers', () => {
	assert.deepEqual(names({ keywords: ['初音ミク'] }), ['初音未来'])
	assert.deepEqual(names({ description: 'Vocal: 重音テト' }), ['重音テト'])
	assert.deepEqual(names({ description: 'Vo. 诗岸' }), ['诗岸'])
	assert.deepEqual(names({ album: 'Luo Tianyi 合辑' }), ['洛天依'])
	assert.deepEqual(names({ subtitle: 'feat. Kagamine Rin' }), ['镜音铃'])
	assert.deepEqual(names({ artistName: 'Hatsune Miku' }), ['初音未来'])

	for (const singer of VIRTUAL_SINGERS) {
		assert(singer.color.startsWith('#'))
		assert.deepEqual(names({ keywords: [singer.name, 'Vocaloid'] }), [
			singer.name,
		])
	}
})

test('title aliases suppress redundant tags and prevent producers being mislabeled', () => {
	assert.deepEqual(
		names({
			title: '【洛天依】原创曲',
			keywords: ['Luo Tianyi'],
			artistName: 'P主',
		}),
		[],
	)
	assert.deepEqual(
		names({
			title: 'Hatsune Miku - Song',
			keywords: ['初音ミク'],
			artistName: 'DECO*27',
		}),
		[],
	)
	assert.deepEqual(
		names({
			title: '【洛天依】合唱',
			keywords: ['洛天依', '言和', '诗岸', '初音ミク'],
		}),
		['言和', '诗岸'],
	)
	assert.deepEqual(
		names({
			keywords: ['piano', 'imagination', 'liverpool', 'guitar'],
			description: `${'x'.repeat(500)} 初音ミク`,
		}),
		[],
	)
})

test('known human singers are retained and title aliases avoid duplicates', () => {
	assert.deepEqual(
		names({ keywords: ['YOASOBI'], artistName: 'Various Artists' }),
		['YOASOBI'],
	)
	assert.deepEqual(names({ description: 'feat. Ado' }), ['Ado'])
	assert.deepEqual(names({ artistName: 'ReoNa - Topic' }), ['ReoNa'])
	assert.deepEqual(
		names({ title: 'Aimer - Ref:rain', artistName: 'Aimer' }),
		[],
	)

	for (const artistName of [
		'未知歌手',
		'未知作者',
		'Various Artists',
		'Unknown Artist',
		'YouTube Music',
		'',
	])
		assert.deepEqual(names({ artistName }), [])
})

test('ambiguous Latin words and ordinary artist metadata never produce singer badges', () => {
	for (const text of [
		'Flower Dance',
		'Project SEKAI',
		'Minus One',
		'Stardust Crusaders',
		'much ado about nothing',
		'je veux aimer',
		'lisa',
		'rime',
	]) {
		assert.deepEqual(names({ title: text, description: text }), [], text)
		assert.deepEqual(
			names({ keywords: [text], artistName: 'Music Channel' }),
			[],
			text,
		)
	}

	for (const artistName of ['Konomi Suzuki', 'Konomi Suzuki - Topic'])
		assert.deepEqual(
			names({
				artistName,
				keywords: ['Konomi Suzuki'],
				description: 'Official music video',
			}),
			[],
		)
})

test('specific virtual singer aliases and case-sensitive human names still match', () => {
	for (const [alias, singer] of [
		['vflower', 'v flower'],
		['v flower', 'v flower'],
		['V4_Flower', 'v flower'],
		['v-flower', 'v flower'],
		['ヴイフラワー', 'v flower'],
		['ヴイフラワ', 'v flower'],
		['永夜 Minus', '永夜Minus'],
		['星界', '星界'],
		['星塵', '星尘'],
		['Xing Chen', '星尘'],
		['Stardust Infinity', '星尘'],
		['Stardust Minus', '星尘'],
		['Stardust Vocaloid', '星尘'],
		['Stardust SynthV', '星尘'],
		['裏命', '里命'],
		['Ado', 'Ado'],
		['LiSA', 'LiSA'],
		['Aimer', 'Aimer'],
	])
		assert.deepEqual(names({ keywords: [alias] }), [singer], alias)

	for (const alias of [
		'avflower',
		'vflower2',
		'花vflower',
		'vflower舞',
		'v  flower',
	])
		assert.deepEqual(names({ keywords: [alias] }), [], alias)
})

test('IA requires uppercase boundaries plus vocal context or an exact artist/keyword', () => {
	const title = 'Original Song'

	for (const input of [
		{ artistName: 'ia' },
		{ keywords: ['ia', 'VOCALOID'] },
		{ description: 'IA' },
		{ keywords: ['feat. IA'] },
		{ description: 'voiced by IA' },
		{ description: 'VOCALOID ia' },
		{ description: 'Vocal: ia' },
		{ description: 'VOCALOID PIANO 1IA IA2' },
	])
		assert.deepEqual(names({ title, ...input }), [], JSON.stringify(input))

	for (const input of [
		{ artistName: 'IA' },
		{ keywords: ['IA'] },
		...['vocaloid', 'cevio', 'aria', 'ボカロ', '初音', '歌姬', '术力口'].map(
			(context) => ({ description: `IA / ${context}` }),
		),
	])
		assert(names({ title, ...input }).includes('IA'), JSON.stringify(input))
	assert.deepEqual(names({ title: 'IA - Song', keywords: ['IA'] }), [])
})

test('explicit vocal credits add other singers only when absent from title and artist', () => {
	for (const credit of [
		'Vocal: Konomi Suzuki',
		'Vocal: : Konomi Suzuki',
		'Vo. Konomi Suzuki',
		'歌：Konomi Suzuki',
		'演唱：Konomi Suzuki',
		'feat. Konomi Suzuki',
	]) {
		assert.deepEqual(names({ artistName: 'Producer', description: credit }), [
			'Konomi Suzuki',
		])
		assert.deepEqual(names({ artistName: 'Producer', keywords: [credit] }), [
			'Konomi Suzuki',
		])
		assert.deepEqual(
			names({ artistName: 'Konomi Suzuki - Topic', description: credit }),
			[],
		)
		assert.deepEqual(
			names({ title: 'Konomi Suzuki - Song', description: credit }),
			[],
		)
	}

	assert.deepEqual(
		names({
			artistName: 'Producer',
			keywords: ['Vocal: Guest Singer'],
			description:
				'Vocal: Guest Singer\nMusic: Producer\nVo. Another Singer / Mix: Engineer',
		}),
		['Guest Singer', 'Another Singer'],
	)
	assert.deepEqual(
		names({
			artistName: 'Producer',
			description: 'Music: Composer\nLyrics: Lyricist',
		}),
		[],
	)
})

test('player metadata decoding is bounded and ignores malformed optional fields', () => {
	assert.deepEqual(
		plain(
			parse({
				videoDetails: {
					title: '新曲 (feat. 初音ミク)',
					keywords: ['初音ミク', 123, null],
					shortDescription: 'Vocal: 重音テト',
					author: 'P主',
				},
				cookie: 'never copied',
			}),
		),
		{
			title: '新曲 (feat. 初音ミク)',
			keywords: ['初音ミク'],
			shortDescription: 'Vocal: 重音テト',
			author: 'P主',
		},
	)

	for (const response of [
		{},
		{ videoDetails: null },
		{ videoDetails: [] },
		{
			videoDetails: {
				title: 12,
				keywords: {},
				shortDescription: 12,
				author: [],
			},
		},
	])
		assert.deepEqual(plain(parse(response)), {
			title: '',
			keywords: [],
			shortDescription: '',
			author: '',
		})
	assert.equal(
		parse({ videoDetails: { title: 'x'.repeat(300) } }).title.length,
		200,
	)
	assert.equal(
		parse({ videoDetails: { shortDescription: 'x'.repeat(900) } })
			.shortDescription.length,
		500,
	)
	assert.equal(
		classifyVocalContent({ title: '新曲', keywords: ['初音ミク'] }).scene,
		'jp_vocaloid',
	)
	assert.equal(
		classifyVocalContent({ title: '新曲', keywords: ['无来'] }).scene,
		'cn_vocaloid',
	)
})

test('only trailing bracketed feature suffixes are removed when checking visible title singers', () => {
	for (const suffix of [
		'（合作音乐人：KAFU）',
		'(合作音乐人: KAFU)',
		'(feat. KAFU)',
		'(ft. KAFU)',
		'[feat. KAFU]',
		'(with KAFU)',
		'【feat. KAFU】',
	]) {
		assert.equal(strip(`Song${suffix}`), 'Song')
		assert.deepEqual(names({ title: `Song${suffix}` }), ['可不'])
	}

	assert.equal(strip('Song (feat. KAFU) [feat. GUMI]'), 'Song')
	assert.equal(strip('(feat. GUMI)'), '(feat. GUMI)')

	for (const title of [
		'【洛天依】原创曲',
		'Hatsune Miku - Song',
		'Aimer - Ref:rain',
		'IA - Song',
		'『ミステリー』 / feat.重音テトSV',
		'Song (Live)',
	])
		assert.equal(strip(title), title)
	assert.deepEqual(names({ title: '『ミステリー』 / feat.重音テトSV' }), [])
})

test('source title supplies missing vocal and guest credits without replacing the displayed title', () => {
	const input = { title: '新曲', sourceTitle: '新曲 (feat. GUMI)' }
	assert.deepEqual(names(input), ['GUMI'])
	assert.equal(input.title, '新曲')
	assert.deepEqual(
		names({
			title: '新曲',
			sourceTitle: '新曲 (feat. Guest Singer)',
			artistName: 'Producer',
		}),
		['Guest Singer'],
	)
})

test('production Art Tracks retain singer tags from WEB player metadata and localized Music titles', () => {
	const fixtures = [
		{
			id: '_tSUW9QUUkE',
			title: 'アフター・フレーバー',
			sourceTitle: 'アフター・フレーバー (feat. GUMI)',
			keywords: ['MIMI', 'GUMI'],
			expected: ['GUMI'],
		},
		{
			id: 'voc0bDYnFw0',
			title: "今はいいんだよ。 - It's okay now（合作音乐人：KAFU）",
			sourceTitle: '今はいいんだよ。 (feat. 可不)',
			keywords: ['MIMI', 'KAFU', '可不'],
			expected: ['可不'],
		},
		{
			id: 'WXol0pbH4oM',
			title: 'ハナタバ - Hanataba（合作音乐人：KAFU）',
			sourceTitle: 'ハナタバ',
			keywords: ['MIMI', 'KAFU', '可不'],
			expected: ['可不'],
		},
		{
			id: 'MTXs3LIAE24',
			title: 'ラビットホール - Rabbit Hole',
			sourceTitle: 'ラビットホール (feat. 初音ミク)',
			keywords: ['DECO*27', '初音ミク'],
			expected: ['初音未来'],
		},
		{
			id: 'ibjWftkJrd4',
			title: 'メズマライザー',
			sourceTitle: 'メズマライザー (feat. 初音ミク & 重音テト)',
			keywords: ['初音ミク', '重音テト'],
			expected: ['初音未来', '重音テト'],
		},
		{
			id: '075raB27CW8',
			title: 'ray (超かぐや姫！ Version)',
			artistName: 'Cosmic Princess Kaguya! - Topic',
			description:
				'Provided to YouTube by Cosmic Princess Kaguya!\n\nray (超かぐや姫！ Version) · Kaguya(cv.Yuko Natsuyoshi) · Yachiyo Runami(cv.Saori Hayami) · Cosmic Princess Kaguya!',
			expected: [
				'Kaguya(cv.Yuko Natsuyoshi)',
				'Yachiyo Runami(cv.Saori Hayami)',
			],
		},
		{
			id: '1JB7IPJ_ixA',
			title: 'White Reaper (Japanese Ver.)',
			artistName: 'Release - Topic',
			description:
				'Provided to YouTube by NHN BUGS\n\nWhite Reaper (Japanese Ver.) · Konomi Suzuki\n\nBrowndust2 Original Soundtrack Vol.1',
			expected: ['Konomi Suzuki'],
		},
		{
			id: 'nqTmucJwa8g',
			title: 'いますぐ輪廻',
			artistName: 'NAKISO - Topic',
			keywords: ['NAKISO', 'なきそ', 'Retry Now'],
			description:
				'Provided to YouTube by NAKISO\n\nいますぐ輪廻 · NAKISO\n\nRetry Now',
			expected: [],
		},
	]

	for (const fixture of fixtures) {
		const tags = parse({
			videoDetails: {
				title: fixture.sourceTitle,
				keywords: fixture.keywords,
				shortDescription: fixture.description,
			},
		})

		assert.deepEqual(
			names({
				...fixture,
				sourceTitle: tags.title,
				keywords: tags.keywords,
				description: tags.shortDescription,
			}),
			fixture.expected,
			fixture.id,
		)

		if (fixture.sourceTitle?.includes('feat.'))
			assert.deepEqual(
				names({ title: fixture.title, sourceTitle: tags.title }),
				fixture.expected,
				`${fixture.id}: title only`,
			)
	}

	for (const fixture of fixtures.slice(1, 3))
		assert.deepEqual(
			names({ title: fixture.title }),
			['可不'],
			`${fixture.id}: before fetch`,
		)
})

test('ambiguous flower, 狐子 and 羽累 aliases require vocal synthesis context', () => {
	for (const alias of ['flower', 'フラワ', '狐子', '羽累']) {
		assert.deepEqual(names({ keywords: [alias] }), [])

		if (alias === '狐子' || alias === '羽累') {
			assert.deepEqual(names({ description: `Vocal: ${alias}` }), [])
			assert.equal(classifyVocalContent({ title: alias }).scene, 'other')
		}

		for (const context of [
			'Vocaloid',
			'CeVIO',
			'SynthV',
			'Synthesizer V',
			'ボカロ',
			'初音',
			'歌姬',
			'术力口',
		]) {
			assert(
				names({ keywords: [alias, context] }).includes(
					alias === 'flower' || alias === 'フラワ' ? 'v flower' : alias,
				),
			)
		}
	}

	assert.deepEqual(
		names({ title: 'Flower Dance', description: 'Piano music' }),
		[],
	)

	for (const alias of ['sunflower', 'flower2', '花flower', 'flower舞'])
		assert.deepEqual(names({ keywords: [alias, 'Vocaloid'] }), [])
})

test('additional virtual singer names and romanized aliases match precisely', () => {
	for (const [name, aliases] of [
		['歌爱雪', ['歌愛ゆき']],
		['知声', ['知声', 'Chis-A', 'Chis a', 'Chisa']],
		['小春六花', ['小春六花', 'Koharu Rikka']],
		['夏色花梨', ['夏色花梨', 'Natsuki Karin']],
		['花隈千冬', ['花隈千冬', 'Hanakuma Chifuyu']],
		['琴叶茜', ['琴葉茜', 'Kotonoha Akane']],
		['琴叶葵', ['琴葉葵', 'Kotonoha Aoi']],
		['神威がくぽ', ['神威がくぽ', 'がくっぽいど', 'Gakupo', 'Kamui Gakupo']],
		['东北切蒲英', ['東北きりたん', '东北切蒲英', 'Tohoku Kiritan']],
	])
		for (const alias of aliases)
			assert.deepEqual(names({ keywords: [alias] }), [name], alias)
})

test('Topic generated credits skip title, artist, distributor and generic credits', () => {
	assert.deepEqual(
		names({
			title: 'Song',
			artistName: 'Producer - Topic',
			description:
				'Provided to YouTube by Distributor\n\nSong · Producer · Guest Singer · Another Singer\n\nAlbum',
		}),
		['Guest Singer', 'Another Singer'],
	)
	assert.deepEqual(
		names({
			title: 'Song',
			artistName: 'Producer - Topic',
			description: `provided to youtube by Distributor\r\n\r\nSong · Producer · Distributor · IA · Unknown Artist · 未知歌手 · Various Artists · Release · YouTube Music · P主 · ${'x'.repeat(51)} · Guest Singer`,
		}),
		['Guest Singer'],
	)
	assert.deepEqual(
		names({
			title: 'Guest Singer - Song',
			description: 'Provided to YouTube by Label\n\nSong · Guest Singer',
		}),
		[],
	)
	assert.deepEqual(
		names({
			description:
				'Other text\nProvided to YouTube by Label\n\nSong · Guest Singer',
		}),
		[],
	)
})

test('explicit singer keywords take precedence over broad localized category hints', () => {
	assert.equal(
		classifyVocalContent({ title: '本家 翻调', keywords: ['初音ミク'] }).scene,
		'jp_vocaloid',
	)
	assert.equal(
		classifyVocalContent({ title: 'Vocaloid', keywords: ['诗岸'] }).scene,
		'cn_vocaloid',
	)
})

test('enrichment metadata does not turn a song into noise because its description advertises a tutorial', () => {
	const classified = classifyVocalContent({
		title: '新曲',
		keywords: ['初音ミク'],
		description: '制作教程 tutorial / behind the scenes at another link',
	})

	assert.equal(classified.scene, 'jp_vocaloid')
	assert.equal(classified.isNoise, false)
})
