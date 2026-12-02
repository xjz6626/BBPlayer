import type { VVScene } from '@/features/vv/types'

export interface VVDiscoverTag {
	id: string
	name: string
	subtitle: string
	scene: Exclude<VVScene, 'all'>
	accentColor: string
	bilibiliQuery: string
	bilibiliVocalZoneOnly: boolean
	youtubeQuery: string
}

export const VV_DISCOVER_TAGS: readonly VVDiscoverTag[] = [
	{
		id: 'luotianyi',
		name: '洛天依',
		subtitle: '天依的中文歌声',
		scene: 'cn_vocaloid',
		accentColor: '#66CCFF',
		bilibiliQuery: '洛天依 原创',
		bilibiliVocalZoneOnly: true,
		youtubeQuery: '洛天依 Luo Tianyi',
	},
	{
		id: 'stardust',
		name: '星尘',
		subtitle: '星空下的旋律',
		scene: 'cn_vocaloid',
		accentColor: '#9999FF',
		bilibiliQuery: '星尘 原创',
		bilibiliVocalZoneOnly: true,
		youtubeQuery: '星尘 Stardust Synthesizer V',
	},
	{
		id: 'yuezhengling',
		name: '乐正绫',
		subtitle: '绫的热烈歌声',
		scene: 'cn_vocaloid',
		accentColor: '#EE0000',
		bilibiliQuery: '乐正绫 原创',
		bilibiliVocalZoneOnly: true,
		youtubeQuery: '乐正绫 Yuezheng Ling',
	},
	{
		id: 'shian',
		name: '诗岸',
		subtitle: '轻柔的五维歌声',
		scene: 'cn_vocaloid',
		accentColor: '#F4B400',
		bilibiliQuery: '诗岸 原创',
		bilibiliVocalZoneOnly: true,
		youtubeQuery: '诗岸 Shian Synthesizer V',
	},
	{
		id: 'yanhe',
		name: '言和',
		subtitle: '清澈的中文旋律',
		scene: 'cn_vocaloid',
		accentColor: '#00FFCC',
		bilibiliQuery: '言和 原创',
		bilibiliVocalZoneOnly: true,
		youtubeQuery: '言和 Yan He',
	},
	{
		id: 'miku',
		name: '初音ミク',
		subtitle: '从初音开始的未来',
		scene: 'jp_vocaloid',
		accentColor: '#39C5BB',
		bilibiliQuery: '初音ミク 新曲',
		bilibiliVocalZoneOnly: true,
		youtubeQuery: '初音ミク original song',
	},
	{
		id: 'teto',
		name: '重音テト',
		subtitle: 'テト的新声',
		scene: 'jp_vocaloid',
		accentColor: '#E04F6B',
		bilibiliQuery: '重音テト 原创',
		bilibiliVocalZoneOnly: true,
		youtubeQuery: '重音テト original song',
	},
	{
		id: 'kafu',
		name: '可不 KAFU',
		subtitle: '可不的音乐世界',
		scene: 'jp_vocaloid',
		accentColor: '#5B6EF5',
		bilibiliQuery: '可不 KAFU',
		bilibiliVocalZoneOnly: true,
		youtubeQuery: '可不 KAFU original song',
	},
	{
		id: 'kagamine',
		name: '鏡音双子',
		subtitle: 'リン与レン的合奏',
		scene: 'jp_vocaloid',
		accentColor: '#FFA500',
		bilibiliQuery: '鏡音リン 鏡音レン',
		bilibiliVocalZoneOnly: true,
		youtubeQuery: '鏡音リン 鏡音レン original',
	},
	{
		id: 'vocaloid-jp',
		name: '日V新曲',
		subtitle: '发现新的ボカロ声音',
		scene: 'jp_vocaloid',
		accentColor: '#00BFA5',
		bilibiliQuery: '日V 新曲 ボカロ',
		bilibiliVocalZoneOnly: true,
		youtubeQuery: 'ボカロ 新曲 VOCALOID',
	},
	{
		id: 'anisong',
		name: '动漫 OP·ED',
		subtitle: '故事里的主题旋律',
		scene: 'anime',
		accentColor: '#FF6B9D',
		bilibiliQuery: '动漫 OP ED',
		bilibiliVocalZoneOnly: false,
		youtubeQuery: 'anime opening ending anisong',
	},
	{
		id: 'anime-ost',
		name: '番剧剧伴',
		subtitle: '重返故事中的世界',
		scene: 'anime',
		accentColor: '#7C4DFF',
		bilibiliQuery: '番剧 OST 剧伴',
		bilibiliVocalZoneOnly: false,
		youtubeQuery: 'アニメ 劇伴 OST',
	},
]

export function getVVDiscoverTag(id: string): VVDiscoverTag | undefined {
	return VV_DISCOVER_TAGS.find((tag) => tag.id === id)
}

export function getVVDiscoverTags(
	scene: VVScene = 'all',
): readonly VVDiscoverTag[] {
	return scene === 'all'
		? VV_DISCOVER_TAGS
		: VV_DISCOVER_TAGS.flatMap((tag) => (tag.scene === scene ? [tag] : []))
}
