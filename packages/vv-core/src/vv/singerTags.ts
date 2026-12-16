import { array, object, string } from '../youtube/json.ts'
import type { YouTubeResponse } from '../youtube/schema.ts'

export interface SingerTag {
	name: string
	scene: 'vocaloid_cn' | 'vocaloid_jp' | 'anime' | 'other'
	color: string
}

interface SingerDefinition extends SingerTag {
	aliases: RegExp
}

const latin = (names: string) =>
	`(?<![\\p{L}\\p{N}])(?:${names})(?![\\p{L}\\p{N}])`

const singer = (
	name: string,
	scene: SingerTag['scene'],
	color: string,
	aliases: string,
	flags = 'iu',
): SingerDefinition => ({
	name,
	scene,
	color,
	aliases: new RegExp(aliases, flags),
})

export const VIRTUAL_SINGERS: readonly SingerDefinition[] = [
	singer(
		'洛天依',
		'vocaloid_cn',
		'#66A8CC',
		`洛天依|${latin('luo\\s*tian\\s*yi')}`,
	),
	singer(
		'星尘',
		'vocaloid_cn',
		'#8A73BF',
		`星[尘塵]|${latin('xing\\s*chen|stardust\\s*(?:infinity|minus|vocaloid|synthv)')}`,
	),
	singer(
		'乐正绫',
		'vocaloid_cn',
		'#C9484B',
		`乐正绫|樂正綾|${latin('yue\\s*zheng\\s*ling')}`,
	),
	singer('言和', 'vocaloid_cn', '#57A9A1', `言和|${latin('yan\\s*he')}`),
	singer('诗岸', 'vocaloid_cn', '#C28E2C', `诗岸|詩岸|${latin('shi\\s*an')}`),
	singer('海伊', 'vocaloid_cn', '#4888CC', `海伊|${latin('hai\\s*yi')}`),
	singer(
		'苍穹',
		'vocaloid_cn',
		'#3B96AA',
		`苍穹|蒼穹|${latin('cang\\s*qiong')}`,
	),
	singer('赤羽', 'vocaloid_cn', '#BD4C4D', `赤羽|${latin('chi\\s*yu')}`),
	singer('永夜Minus', 'vocaloid_cn', '#756694', '永夜\\s*minus'),
	singer(
		'徵羽摩柯',
		'vocaloid_cn',
		'#72A64C',
		`徵羽摩柯|徵羽摩科|${latin('(?:zheng\\s*yu\\s*)?mo\\s*ke')}`,
	),
	singer(
		'墨清弦',
		'vocaloid_cn',
		'#638788',
		`墨清弦|${latin('mo\\s*qing\\s*xian')}`,
	),
	singer('心华', 'vocaloid_cn', '#C876A0', `心华|心華|${latin('xin\\s*hua')}`),
	singer(
		'乐正龙牙',
		'vocaloid_cn',
		'#668A5B',
		`乐正龙牙|樂正龍牙|${latin('yue\\s*zheng\\s*long\\s*ya')}`,
	),
	singer('牧心', 'vocaloid_cn', '#9375A6', `牧心|${latin('mu\\s*xin')}`),
	singer('青溯', 'vocaloid_cn', '#3B9C9C', `青溯|${latin('qing\\s*su')}`),
	singer('无来', 'vocaloid_cn', '#8576AE', `无来|無來|${latin('wu\\s*lai')}`),
	singer(
		'初音未来',
		'vocaloid_jp',
		'#268F88',
		`初音(?:ミク|未来|未來)|${latin('(?:hatsune\\s*)?miku')}`,
	),
	singer(
		'重音テト',
		'vocaloid_jp',
		'#BD4160',
		`重音(?:テト|teto)|${latin('(?:kasane\\s*)?teto')}`,
	),
	singer(
		'镜音铃',
		'vocaloid_jp',
		'#B28D11',
		`镜音铃|鏡音鈴|鏡音リン|镜音リン|${latin('kagamine\\s*rin')}`,
	),
	singer(
		'镜音连',
		'vocaloid_jp',
		'#BA9823',
		`镜音连|鏡音連|鏡音レン|镜音レン|${latin('kagamine\\s*len')}`,
	),
	singer(
		'巡音流歌',
		'vocaloid_jp',
		'#BE6A91',
		`巡音(?:ルカ|流歌)|${latin('megurine\\s*luka')}`,
	),
	singer(
		'GUMI',
		'vocaloid_jp',
		'#589C43',
		`メグッポイド|${latin('gumi|megpoid')}`,
	),
	singer('KAITO', 'vocaloid_jp', '#486CBE', latin('kaito')),
	singer('MEIKO', 'vocaloid_jp', '#BF4848', latin('meiko')),
	singer('可不', 'vocaloid_jp', '#6896B5', `可不|${latin('kafu')}`),
	singer('星界', 'vocaloid_jp', '#8270AD', '星界'),
	singer('里命', 'vocaloid_jp', '#AE6992', '里命|裏命'),
	singer(
		'IA',
		'vocaloid_jp',
		'#BF86A2',
		'(?<![A-Za-z0-9])IA(?![A-Za-z0-9])',
		'u',
	),
	singer(
		'v flower',
		'vocaloid_jp',
		'#8965A3',
		`ヴイフラワ(?:ー)?|${latin('v4?[\\s_-]?flower')}`,
	),
	singer(
		'歌爱雪',
		'vocaloid_jp',
		'#B84D56',
		`歌爱雪|歌愛ユキ|歌愛ゆき|${latin('kaai\\s*yuki')}`,
	),
	singer(
		'足立レイ',
		'vocaloid_jp',
		'#BD7C38',
		`足立レイ|${latin('adachi\\s*rei')}`,
	),
	singer(
		'结月缘',
		'vocaloid_jp',
		'#9875BE',
		`结月缘|結月ゆかり|${latin('yuzuki\\s*yukari')}`,
	),
	singer(
		'音街鳗',
		'vocaloid_jp',
		'#5278BE',
		`音街鳗|音街鰻|音街ウナ|${latin('otomachi\\s*una')}`,
	),
	singer(
		'ずんだもん',
		'vocaloid_jp',
		'#639B49',
		`ずんだもん|${latin('zundamon')}`,
	),
	singer('知声', 'vocaloid_jp', '#BD615C', `知声|${latin('chis[-\\s]?a')}`),
	singer(
		'小春六花',
		'vocaloid_jp',
		'#8A75AE',
		`小春六花|${latin('koharu\\s*rikka')}`,
	),
	singer(
		'夏色花梨',
		'vocaloid_jp',
		'#B95B79',
		`夏色花梨|${latin('natsuki\\s*karin')}`,
	),
	singer(
		'花隈千冬',
		'vocaloid_jp',
		'#668C8A',
		`花隈千冬|${latin('hanakuma\\s*chifuyu')}`,
	),
	singer(
		'琴叶茜',
		'vocaloid_jp',
		'#BA697D',
		`琴[叶葉]茜|${latin('kotonoha\\s*akane')}`,
	),
	singer(
		'琴叶葵',
		'vocaloid_jp',
		'#708FBD',
		`琴[叶葉]葵|${latin('kotonoha\\s*aoi')}`,
	),
	singer(
		'神威がくぽ',
		'vocaloid_jp',
		'#8B6CAD',
		`神威がくぽ|がくっぽいど|${latin('(?:kamui\\s*)?gakupo')}`,
	),
	singer(
		'东北切蒲英',
		'vocaloid_jp',
		'#9C645C',
		`東北きりたん|东北切蒲英|${latin('tohoku\\s*kiritan')}`,
	),
	singer('狐子', 'vocaloid_jp', '#AB805F', '狐子'),
	singer('羽累', 'vocaloid_jp', '#8E9B69', '羽累'),
]

const HUMAN_SINGERS = [
	singer('Ado', 'anime', '#486AB1', latin('Ado'), 'u'),
	singer('YOASOBI', 'anime', '#B75C83', latin('yoasobi')),
	singer('ReoNa', 'anime', '#98764D', latin('reona')),
	singer('LiSA', 'anime', '#BD608B', latin('LiSA'), 'u'),
	singer('Aimer', 'anime', '#6C829A', latin('Aimer'), 'u'),
	singer(
		'星街彗星',
		'anime',
		'#4888C3',
		`星街(?:彗星|すいせい)|${latin('(?:hoshimachi\\s*)?suisei')}`,
	),
	singer('花谱', 'anime', '#8F78B5', `花谱|花譜|${latin('kaf')}`),
]

export interface SingerTagInput {
	title: string
	sourceTitle?: string
	artistName?: string
	album?: string
	subtitle?: string
	keywords?: readonly string[]
	description?: string
}

const normalize = (text: string) => text.normalize('NFKC')

export const VOCAL_CONTEXT =
	/vocaloid|cevio|synthv|synthesizer\s*v|ボカロ|初音|歌姬|术力口/i

export function stripTrailingFeatSuffix(title: string): string {
	let core = title

	const suffix =
		/\s*[(（[［【]\s*(?:合作音乐人\s*[:：]|feat\.|ft\.|with\b)[^()（）[\]［］【】]*[)）\]］】]\s*$/iu

	while (suffix.test(core)) core = core.replace(suffix, '').trimEnd()

	return core.trim() ? core : title
}

export function extractMissingSingerTags(input: SingerTagInput): SingerTag[] {
	const title = normalize(input.title)
	const coreTitle = stripTrailingFeatSuffix(title)

	const metadata = normalize(
		[
			input.sourceTitle,
			input.artistName,
			input.album,
			input.subtitle,
			...(input.keywords ?? []),
			input.description?.slice(0, 500),
		]
			.filter(Boolean)
			.join(' '),
	)

	// If a virtual singer is already in the title, never relabel the producer as the singer.
	const content = `${title} ${metadata}`
	const hasVocalContext = VOCAL_CONTEXT.test(content)

	const hasIAContext =
		/vocaloid|cevio|aria|ボカロ|初音|歌姬|术力口/i.test(content) ||
		input.artistName === 'IA' ||
		input.keywords?.includes('IA') === true

	const virtual = VIRTUAL_SINGERS.filter(
		(item) =>
			(item.name !== 'IA' || hasIAContext) &&
			(!['狐子', '羽累'].includes(item.name) || hasVocalContext) &&
			(item.aliases.test(content) ||
				(item.name === 'v flower' &&
					hasVocalContext &&
					/(?<![\p{L}\p{N}])(?:flower|フラワ)(?![\p{L}\p{N}])/iu.test(
						content,
					))),
	)

	const known = virtual.length
		? virtual
		: HUMAN_SINGERS.filter((item) => item.aliases.test(metadata))

	if (known.length)
		return known
			.filter((item) => !item.aliases.test(coreTitle))
			.slice(0, 2)
			.map(({ name, scene, color }) => ({ name, scene, color }))

	const artist = normalize(input.artistName ?? '')
		.replace(/\s*[-–]\s*Topic$/i, '')
		.trim()
		.toLowerCase()

	const credits = [
		input.sourceTitle,
		...(input.keywords ?? []),
		input.description?.slice(0, 500),
	]

	const tags = new Map<string, SingerTag>()
	const description = normalize(input.description?.slice(0, 500) ?? '')

	const topic = description.match(
		/^Provided to YouTube by ([^\r\n]+)\r?\n\s*([^\r\n]+)/i,
	)

	const distributor = topic?.[1].trim().toLowerCase()

	const addCredit = (name: string) => {
		name = name.trim()
		const key = name.toLowerCase()

		if (
			!name ||
			name.length > 50 ||
			key === 'ia' ||
			key === artist ||
			key === distributor ||
			(['狐子', '羽累'].includes(name) && !hasVocalContext) ||
			coreTitle.toLowerCase().includes(key) ||
			/^(?:未知(?:歌手|作者)?|unknown(?: artist)?|various artists|release|音楽|音乐|music|youtube music|p主)$/i.test(
				name,
			)
		)
			return
		tags.set(key, { name, scene: 'other', color: '#7286A5' })
	}

	for (const name of topic?.[2].split('·').slice(1) ?? []) addCredit(name)

	for (const credit of credits) {
		if (!credit) continue

		const matches = normalize(credit).matchAll(
			/(?:^|[\s|/／;；,，([【])(?:vocals?\s*:|vo\.\s*:?|演唱\s*:|歌\s*:|feat\.\s*:?)[ \t]*([^\n\r|/／;；,，。()[\]【】]+)/giu,
		)

		for (const match of matches) {
			addCredit(match[1].replace(/^[:\s]+/u, ''))
		}
	}

	return [...tags.values()].slice(0, 2)
}

export interface YouTubePlayerTags {
	title: string
	keywords: string[]
	shortDescription: string
	author: string
}

export function parseYouTubePlayerTags(
	response: YouTubeResponse,
): YouTubePlayerTags {
	const details = object(response.videoDetails)

	return {
		title: string(details.title).slice(0, 200),
		keywords: array(details.keywords)
			.flatMap((value) => {
				const keyword = string(value)

				return keyword ? [keyword.slice(0, 200)] : []
			})
			.slice(0, 100),
		shortDescription: string(details.shortDescription).slice(0, 500),
		author: string(details.author).slice(0, 200),
	}
}
