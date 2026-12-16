const knownProducer =
	/^(?:DECO\*27|ピノキオピー|PinocchioP|ピノキオP|鬱P|Utsu-P|Neru|じん|JIN|wowaka|ハチ|米津玄師|八王子P|40mP|みきとP|MikitoP|Giga|kz|livetune|ryo|supercell|MARETU|Kanaria|かいりきベア|きくお|Kikuo|稲葉曇|inabakumori|柊マグネタイト|Orangestar|n-buna|ナユタン星人|ナブナ|バルーン|ぬゆり|ツミキ|syudou|すりぃ|r-906|Ayase|れるりり|sasakure\.UK|doriko|ゆよゆっぺ|cosMo(?:@暴走P)?|ilem|乌龟Sui|烏龜Sui|COP|litterzy|雨狸|纯白P|純白P)$/iu

const vocalist =
	/^(?:初音ミク|初音未来|初音未來|洛天依|重音テト|重音Teto|可不|星尘|星塵|言和|乐正绫|樂正綾|鏡音リン|鏡音レン|镜音铃|镜音连|巡音ルカ|GUMI|IA|flower|v_flower|音街ウナ|結月ゆかり|歌愛ユキ|ずんだもん|Hatsune Miku|Kasane Teto)$/i

const parentheticalNoise =
	/^(?:(?:official\s+)?(?:music\s+video|lyric\s+video|lyrics?\s+video|mv|pv)|full\s+ver(?:sion)?\.?|tv\s+size|(?:feat|ft)(?:\.\s*|\s+).+|cover)$/i

function normalizeArtist(name: string): string {
	return name
		.replace(/\s*-\s*Topic\s*$/i, '')
		.trim()
		.toLowerCase()
}

function stripDecorations(title: string): string {
	return title
		.replace(/【[^】]*】|\[[^\]]*\]/g, ' ')
		.replace(/[（(]([^()（）]*)[)）]/g, (original: string, label: string) =>
			parentheticalNoise.test(label.trim()) ||
			/^(?:合作音乐人|合作音樂人)\s*[:：]/.test(label.trim()) ||
			vocalist.test(label.trim()) ||
			/原创|原創|翻调|翻調|翻唱/.test(label)
				? ' '
				: original,
		)
		.replace(/\s*-\s*Topic\s*$/i, '')
		.replace(/\s+(?:feat|ft)(?:\.\s*|\s+).+$/i, '')
		.replace(/\s*[/／]\s*([^/／]+)$/, (original: string, label: string) =>
			vocalist.test(label.trim()) ? '' : original,
		)
		.replace(/(?:\s+[-–—|]\s*)?\b(?:TV\s+Size|Full\s+Ver(?:sion)?\.?)\s*$/i, '')
		.replace(/\s+[-–—|]\s*$/, '')
		.replace(/\s+/g, ' ')
		.trim()
}

export function cleanVocaloidLyricKeyword(
	title: string,
	artistName?: string,
): string {
	const original = title.trim()
	const quoted = /《([^》]+)》|「([^」]+)」|『([^』]+)』/.exec(original)
	let keyword = quoted?.[1] ?? quoted?.[2] ?? quoted?.[3] ?? original
	let cleaned = stripDecorations(keyword)

	while (cleaned !== keyword) {
		keyword = cleaned
		cleaned = stripDecorations(keyword)
	}

	// Only spaced separators can introduce an author; keep titles like R-906 and A-B intact.
	const authorPrefix = /^(.+?)(?:\s+-\s+Topic)?\s+[-–—]\s+(.+)$/i.exec(keyword)

	if (authorPrefix) {
		const author = normalizeArtist(authorPrefix[1])

		if (
			(artistName && author === normalizeArtist(artistName)) ||
			knownProducer.test(author) ||
			/^(?:[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}][\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}A-Za-z0-9_*]*|[A-Za-z0-9_*]*[a-z])[PＰ]$/u.test(
				authorPrefix[1].trim(),
			)
		) {
			keyword = stripDecorations(authorPrefix[2])
		}
	}

	// Music titles often carry a Latin translation after their original title.
	const bilingual = /^(.+?)\s+[-–—]\s+(.+)$/.exec(keyword)

	const cjk =
		/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u

	if (bilingual && cjk.test(bilingual[1]) && !cjk.test(bilingual[2])) {
		keyword = stripDecorations(bilingual[1])
	}

	return keyword || original
}
