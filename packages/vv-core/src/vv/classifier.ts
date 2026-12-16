import type {
	BilibiliTrack,
	UnifiedTrack,
	VVScene,
	YouTubeSongItem,
} from '../types/media.ts'

import { VIRTUAL_SINGERS, VOCAL_CONTEXT } from './singerTags.ts'

export interface VocalContentInput {
	title: string
	artistName?: string
	tags?: readonly string[]
	keywords?: readonly string[]
	description?: string
	album?: string
	subtitle?: string
	tid?: number
	tid_v2?: number
	tname?: string
	duration?: number
	mediaKind?: 'song' | 'mv' | 'short' | 'live'
}

export interface VocalContentClassification {
	scene: Exclude<VVScene, 'all'> | 'other'
	score: number
	badges: string[]
	isNoise: boolean
}

const CN =
	/洛天依|言和|乐正绫|樂正綾|乐正龙牙|徵羽摩柯|墨清弦|星尘|星塵|海伊|赤羽|苍穹|诗岸|詩岸|永夜minus|五维介质|\b(?:luo\s*tianyi|yuezheng\s*ling|yanhe|xingchen|stardust)\b|vsinger|ace虚拟歌姬|synthesizer v\s*中文|x studio|中v|中术力口|翻调|本家/i

const JP =
	/初音ミク|初音未来|\bmiku\b|重音テト|\bteto\b|可不|\bkafu\b|鏡音(?:リン|レン|双子)|镜音|巡音ルカ|巡音流歌|\bmegurine(?:\s+luka)?\b|\bkagamine\s+(?:rin|len)\b|\b(?:meiko|kaito|gumi|ia|utau|vocaloid|cevio)\b|\bv?\s*flower\b|星界|ずんだもん|ボカロ|プロセカ|project sekai|deco\*?27|ピノキオピー|pinocchiop|稲葉曇|inabakumori|柊キライ|kanaria|wowaka|米津玄師|ハチ|なとり|いよわ|iyowa|sasakure\.uk|r-906|原口沙輔|きくお|kikuo|日v|日术力口/i

const ANIME =
	/\b(?:op|ed|ost|anime|anisong)\b|アニメ|主題歌|主题曲|挿入歌|劇伴|动漫|番剧|tv size|剧场版|劇場版|\blisa\b|\baimer\b|yoasobi|reona|澤野弘之|泽野弘之|梶浦由記|結束バンド|ave mujica|mygo|\bcv\.|声優|声优|キャラクターソング|キャラソン|soundtrack|原声带|原聲帶|\bado\b|星街(?:彗星|すいせい)|\bsuisei\b|花[谱譜]|konomi\s*suzuki|鈴木このみ|\bclaris\b|\begoist\b|hololive|ホロライブ/i

const NOISE =
	/雑談|杂谈|直播|生配信|配信アーカイブ|直播回放|教程|教学|开箱|unboxing|\breaction\b|\btutorial\b|\blivestream\b|\blive stream\b|making of|behind the scenes|メイキング|告知|お知らせ|饭拍|乐评|#shorts/i

/** Classify metadata without I/O; explicit singers take priority over broad category hints. */
export function classifyVocalContent(
	input: VocalContentInput,
): VocalContentClassification {
	const content = [
		input.title,
		input.artistName ?? '',
		...(input.tags ?? []),
		...(input.keywords ?? []),
		input.album ?? '',
		input.subtitle ?? '',
		input.description?.slice(0, 500) ?? '',
	].join(' ')

	const inVocalZone =
		input.tid === 30 ||
		input.tid_v2 === 2022 ||
		/VOCALOID|V[·・]U/i.test(input.tname ?? '')

	const singers = VIRTUAL_SINGERS.filter(
		(singer) =>
			(!['狐子', '羽累'].includes(singer.name) ||
				VOCAL_CONTEXT.test(content)) &&
			singer.aliases.test(content.normalize('NFKC')),
	)

	const cnSinger = singers.some((singer) => singer.scene === 'vocaloid_cn')
	const jpSinger = singers.some((singer) => singer.scene === 'vocaloid_jp')
	const cn = cnSinger || (!jpSinger && CN.test(content))
	const jp = jpSinger || JP.test(content)
	const anime = ANIME.test(content)

	const scene = cn
		? 'vocaloid_cn'
		: jp
			? 'vocaloid_jp'
			: anime
				? 'anime'
				: inVocalZone
					? 'vocaloid_cn'
					: 'other'

	const noiseContent = [
		input.title,
		input.artistName ?? '',
		...(input.tags ?? []),
	].join(' ')

	const isNoise =
		NOISE.test(noiseContent) ||
		input.mediaKind === 'short' ||
		input.mediaKind === 'live' ||
		((input.duration ?? 0) > 900 &&
			!/album|专辑|專輯|アルバム/i.test(input.title))

	const badges: string[] = []

	if (scene === 'vocaloid_cn') badges.push('中V')

	if (scene === 'vocaloid_jp') badges.push('日V')

	if (scene === 'anime') badges.push('动漫')

	if (input.mediaKind === 'mv') badges.push('MV')
	const relevance = cn || jp || anime ? 80 : inVocalZone ? 65 : 20

	return {
		scene,
		score: isNoise ? 0 : Math.min(100, relevance + (inVocalZone ? 10 : 0)),
		badges,
		isNoise,
	}
}

/** Ignore presentation tags when identifying the same song across platforms. */
function normalizedTitle(title: string): string {
	return title
		.normalize('NFKC')
		.toLowerCase()
		.replace(/<[^>]*>/g, '')
		.replace(/【[^】]*】|\[[^\]]*\]/g, '')
		.replace(/\((?:official[^)]*|music video|mv|pv|lyric[^)]*|4k|hd)\)/g, '')
		.replace(/\b(?:official|music video|lyric video|mv|pv)\b/g, '')
		.replace(/[\s\p{P}\p{S}]/gu, '')
}

/** ratio is the number of Bilibili tracks per YouTube track; order within each source is stable. */
export function interleaveTracks(
	bilibiliTracks: readonly UnifiedTrack[],
	youtubeTracks: readonly UnifiedTrack[],
	ratio = 1,
): UnifiedTrack[] {
	const result: UnifiedTrack[] = []
	const keys = new Set<string>()
	const titles = new Set<string>()
	const batch = Number.isFinite(ratio) ? Math.max(1, Math.floor(ratio)) : 1
	let b = 0
	let y = 0

	const add = (track: UnifiedTrack) => {
		const title = normalizedTitle(track.title)

		if (keys.has(track.uniqueKey) || (title && titles.has(title))) return
		keys.add(track.uniqueKey)

		if (title) titles.add(title)
		result.push(track)
	}

	while (b < bilibiliTracks.length || y < youtubeTracks.length) {
		for (let i = 0; i < batch && b < bilibiliTracks.length; i++)
			add(bilibiliTracks[b++])

		if (y < youtubeTracks.length) add(youtubeTracks[y++])
	}

	return result
}

export function toUnifiedBilibiliTrack(
	track: BilibiliTrack,
	metadata: Partial<VocalContentInput> = {},
): UnifiedTrack {
	const classification = classifyVocalContent({
		...metadata,
		title: track.title,
		artistName: track.artist?.name,
		duration: track.duration,
	})

	return {
		uniqueKey: track.uniqueKey,
		source: 'bilibili',
		title: track.title,
		artistName: track.artist?.name ?? '未知作者',
		artistId: track.artist?.remoteId ?? undefined,
		artistAvatarUrl: track.artist?.avatarUrl,
		coverUrl: track.coverUrl,
		duration: track.duration,
		scene: classification.scene,
		score: classification.score,
		badges: classification.badges,
		bilibiliTrack: track,
	}
}

export function toUnifiedYouTubeTrack(song: YouTubeSongItem): UnifiedTrack {
	const classification = classifyVocalContent({
		...song,
		keywords: [...(song.keywords ?? []), song.sourceTitle ?? ''],
	})

	const channel = /(?:channel\/)?(UC[A-Za-z0-9_-]+)/

	return {
		uniqueKey: `youtube::${song.videoId}`,
		source: 'youtube',
		title: song.title,
		artistName: song.artistName || '未知歌手',
		artistId:
			song.artistChannelId?.match(channel)?.[1] ??
			song.artistUrl.match(channel)?.[1],
		artistAvatarUrl: song.artistAvatarUrl,
		coverUrl: song.coverUrl,
		duration: song.duration,
		scene: classification.scene,
		score: classification.score,
		badges: classification.badges,
		viewCountText: song.viewCountText,
		youtubeSong: song,
	}
}
