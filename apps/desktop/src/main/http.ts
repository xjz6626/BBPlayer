export const CHROME_USER_AGENT =
	'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/145.0.0.0 Safari/537.36'

export const BILIBILI_ORIGIN = 'https://www.bilibili.com'
export const YOUTUBE_MUSIC_ORIGIN = 'https://music.youtube.com'

export interface UpstreamStream {
	url: string
	headers: HeadersInit
	duration: number
	mimeType: string
	expiresAt: number
}

export function isHost(hostname: string, domain: string) {
	return hostname === domain || hostname.endsWith(`.${domain}`)
}

export async function fetchText(url: URL, init: RequestInit) {
	const response = await fetch(url, {
		...init,
		redirect: 'error',
		signal: AbortSignal.timeout(15_000),
	})

	if (!response.ok) {
		await response.body?.cancel()
		throw new Error(`${url.hostname}${url.pathname} HTTP ${response.status}`)
	}

	return response.text()
}

export function cookiesFromHeader(header: string) {
	const cookies = new Map<string, string>()

	for (const part of header.split(';')) {
		const equals = part.indexOf('=')

		if (equals > 0)
			cookies.set(part.slice(0, equals).trim(), part.slice(equals + 1).trim())
	}

	return cookies
}
