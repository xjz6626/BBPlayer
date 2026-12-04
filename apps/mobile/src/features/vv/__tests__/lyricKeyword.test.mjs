import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import vm from 'node:vm'

import ts from 'typescript'

const module = { exports: {} }

const code = ts.transpileModule(
	readFileSync(new URL('../lyricKeyword.ts', import.meta.url), 'utf8'),
	{
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ES2022,
		},
	},
).outputText

vm.runInNewContext(code, { module, exports: module.exports })

const { cleanVocaloidLyricKeyword: clean } = module.exports

const cases = [
	[
		"今はいいんだよ。 - It's okay now（合作音乐人：KAFU）",
		undefined,
		'今はいいんだよ。',
	],
	[
		'アフター・フレーバー - After Flavor（合作音乐人：GUMI）',
		undefined,
		'アフター・フレーバー',
	],
	['いますぐ輪廻 - Retry Now', undefined, 'いますぐ輪廻'],
	['ビビデバ - BIBBIDIBA', undefined, 'ビビデバ'],
	[
		'ray (超かぐや姫！ Version) - Ray (Cosmic Princess Kaguya! Version)',
		undefined,
		'ray (超かぐや姫！ Version)',
	],
	['歌 – Song (合作音乐人: Artist)', undefined, '歌'],
	['노래 — Song（feat. Singer）', undefined, '노래'],
	['曲 (ft. Singer)', undefined, '曲'],
	['曲 [feat. Singer]', undefined, '曲'],
	['DECO*27 - 曲 - Song（合作音樂人：KAFU）', undefined, '曲'],
	['アーティスト - Song', 'アーティスト', 'Song'],
	['曲 - 另一首歌', undefined, '曲 - 另一首歌'],
	['【洛天依原创】普通DISCO【PV付】', undefined, '普通DISCO'],
	[
		'【初音ミク】ラビットホール [Official MV] [4K] [中文字幕]',
		undefined,
		'ラビットホール',
	],
	['达拉崩吧（洛天依原创曲）', undefined, '达拉崩吧'],
	['勾指起誓（洛天依翻调）', undefined, '勾指起誓'],
	['夜に駆ける（洛天依翻唱）', undefined, '夜に駆ける'],
	['Song（原創曲）', undefined, 'Song'],
	['Song（翻調）', undefined, 'Song'],
	['Song (Official MV)', undefined, 'Song'],
	['Song (Official Music Video)', undefined, 'Song'],
	['Song (Music Video)', undefined, 'Song'],
	['Song (Lyric Video)', undefined, 'Song'],
	['Song (PV)', undefined, 'Song'],
	['Song (MV)', undefined, 'Song'],
	['Song (Full Ver.)', undefined, 'Song'],
	['Song (TV Size)', undefined, 'Song'],
	['Song - TV Size', undefined, 'Song'],
	['Song (feat. 初音ミク)', undefined, 'Song'],
	['Song (ft. 洛天依)', undefined, 'Song'],
	['Song (feat.初音ミク)', undefined, 'Song'],
	['Song feat.初音ミク', undefined, 'Song'],
	['Song ft.洛天依', undefined, 'Song'],
	['Song (cover)', undefined, 'Song'],
	['Song (初音ミク)', undefined, 'Song'],
	['Song (洛天依)', undefined, 'Song'],
	['Song feat. 初音ミク', undefined, 'Song'],
	['Song FT. 洛天依', undefined, 'Song'],
	['Song / 初音ミク', undefined, 'Song'],
	['Song / 洛天依', undefined, 'Song'],
	['Song / 重音テト', undefined, 'Song'],
	['Song / 可不', undefined, 'Song'],
	['Song / 星尘', undefined, 'Song'],
	['Song / 初音ミク / 重音テト', undefined, 'Song'],
	['Song - Topic', undefined, 'Song'],
	['Song - Topic (Official MV)', undefined, 'Song'],
	['Song / 洛天依 feat. 初音ミク - Topic', undefined, 'Song'],
	[
		'【动漫OP】《残酷な天使のテーゼ》[中文字幕]',
		undefined,
		'残酷な天使のテーゼ',
	],
	['TVアニメ ED「花の塔 (TV Size)」[Lyric Video]', undefined, '花の塔'],
	['『アイドル feat. 初音ミク』(Official MV)', undefined, 'アイドル'],
	['《Song - TV Size feat. 洛天依》', undefined, 'Song'],
	['【翻唱】《Song [4K] (Full Ver.)》', undefined, 'Song'],
	['DECO*27 - ラビットホール feat. 初音ミク', undefined, 'ラビットホール'],
	['PinocchioP - 神っぽいな (Official MV)', undefined, '神っぽいな'],
	['鬱P - Song', undefined, 'Song'],
	['40mP - からくりピエロ', undefined, 'からくりピエロ'],
	['新作者P - 新曲', undefined, '新曲'],
	['ilem - 普通DISCO', undefined, '普通DISCO'],
	['YOASOBI - アイドル (Official MV)', 'yoasobi - Topic', 'アイドル'],
	['Aimer - 残響散歌', 'AIMER', '残響散歌'],
	['Artist - Topic - Song', 'Artist', 'Song'],
	['Artist - Song - Part Two', 'Artist - Topic', 'Song - Part Two'],
	['R-906', undefined, 'R-906'],
	['A-B', undefined, 'A-B'],
	['R-906 - A-B', undefined, 'A-B'],
	['A - B', undefined, 'A - B'],
	['Help - Me', undefined, 'Help - Me'],
	['HELP - ME', undefined, 'HELP - ME'],
	['STOP - THE WORLD', undefined, 'STOP - THE WORLD'],
	['Other Artist - Song', 'Different Artist', 'Other Artist - Song'],
	['Song (English Version)', undefined, 'Song (English Version)'],
	['Song / Other Artist', undefined, 'Song / Other Artist'],
	['  A   B  ', undefined, 'A B'],
	['【初音ミク】[Official MV]', undefined, '【初音ミク】[Official MV]'],
	['  (MV)  ', undefined, '(MV)'],
	['《(TV Size)》', undefined, '《(TV Size)》'],
	['   ', undefined, ''],
]

for (const [title, artist, expected] of cases) {
	test(`lyric keyword: ${title || '(empty)'}`, () => {
		assert.equal(clean(title, artist), expected)
	})
}
