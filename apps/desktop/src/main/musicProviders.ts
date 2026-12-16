import {
	constants,
	createCipheriv,
	createDecipheriv,
	createHash,
	publicEncrypt,
	randomInt,
} from 'node:crypto'

import { parseYouTubeResponse, type YouTubeValue } from '@bbplayer/vv-core'

import { CHROME_USER_AGENT, fetchText } from './http'

const NETEASE_ORIGIN = 'https://music.163.com'
const QQ_ORIGIN = 'https://y.qq.com'
const EAPI_KEY = 'e82ckenh8dichen8'
const WEAPI_IV = '0102030405060708'
const BASE62 = 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789'

const NETEASE_RSA_KEY =
	'-----BEGIN PUBLIC KEY-----\nMIGfMA0GCSqGSIb3DQEBAQUAA4GNADCBiQKBgQDgtQn2JZ34ZC28NWYpAUd98iZ37BUrX/aKzmFbt7clFSs6sXqHauqKWqdtLkF2KexO40H1YTX8z2lSgBBOAxLsvaklV8k4cBFK9snQXE9/DDaFt6Rr7iVZMldczhC0JNgTz+SHXT6CBHuX3e9SdB1Ua44oncaTWz7OBGLbCiK45wIDAQAB\n-----END PUBLIC KEY-----'

interface NeteaseBody {
	[key: string]: string | number
}

export function number(value: YouTubeValue) {
	return Number.isFinite(value) ? Number(value) : 0
}

function encryptCbc(text: string, key: string) {
	const cipher = createCipheriv('aes-128-cbc', key, WEAPI_IV)

	return Buffer.concat([cipher.update(text), cipher.final()]).toString('base64')
}

export async function neteaseWeapi(path: string, payload: NeteaseBody) {
	const secret = Array.from(
		{ length: 16 },
		() => BASE62[randomInt(BASE62.length)],
	).join('')

	const keyBlock = Buffer.alloc(128)

	for (let index = 0; index < secret.length; index++)
		keyBlock[keyBlock.length - index - 1] = secret.charCodeAt(index)

	const encSecKey = publicEncrypt(
		{ key: NETEASE_RSA_KEY, padding: constants.RSA_NO_PADDING },
		keyBlock,
	).toString('hex')

	const params = encryptCbc(
		encryptCbc(
			JSON.stringify({ ...payload, csrf_token: '' }),
			'0CoJUm6Qyw8W8jud',
		),
		secret,
	)

	const data = parseYouTubeResponse(
		await fetchText(new URL('/weapi' + path, NETEASE_ORIGIN), {
			method: 'POST',
			headers: { Referer: NETEASE_ORIGIN, 'User-Agent': CHROME_USER_AGENT },
			body: new URLSearchParams({ params, encSecKey }),
		}),
	)

	if (data.code !== 200)
		throw new Error('NetEase search failed (' + number(data.code) + ')')

	return data
}

export async function neteaseEapi(path: string, payload: NeteaseBody) {
	const header = {
		osver: '16.3',
		deviceId: '265B59C3-C5DE-4876-8A33-FD52CD5C2960',
		os: 'ios',
		appver: '8.7.01',
		__csrf: '',
	}

	const uri = '/api' + path
	const text = JSON.stringify({ ...payload, header, e_r: true })

	const digest = createHash('md5')
		.update('nobody' + uri + 'use' + text + 'md5forencrypt')
		.digest('hex')

	const cipher = createCipheriv('aes-128-ecb', EAPI_KEY, null)

	const params = Buffer.concat([
		cipher.update([uri, text, digest].join('-36cd479b6b5-')),
		cipher.final(),
	])
		.toString('hex')
		.toUpperCase()

	const response = await fetch('https://interface3.music.163.com/eapi' + path, {
		method: 'POST',
		headers: {
			Referer: NETEASE_ORIGIN,
			'User-Agent': 'NeteaseMusic 9.0.90/5038 (iPhone; iOS 16.2; zh_CN)',
			Cookie: Object.entries(header)
				.map(([key, value]) => key + '=' + value)
				.join('; '),
		},
		body: new URLSearchParams({ params }),
		redirect: 'error',
		signal: AbortSignal.timeout(15_000),
	})

	if (!response.ok) {
		await response.body?.cancel()
		throw new Error('NetEase ' + path + ' HTTP ' + response.status)
	}

	const bytes = Buffer.from(await response.arrayBuffer())
	let json = bytes.toString('utf8')

	if (!json.trimStart().startsWith('{')) {
		const decipher = createDecipheriv('aes-128-ecb', EAPI_KEY, null)
		json = Buffer.concat([decipher.update(bytes), decipher.final()]).toString(
			'utf8',
		)
	}

	const data = parseYouTubeResponse(json)

	if (data.code !== 200)
		throw new Error('NetEase ' + path + ' failed (' + number(data.code) + ')')

	return data
}

export async function requestQq(url: URL, payload?: string) {
	const data = parseYouTubeResponse(
		await fetchText(url, {
			method: payload ? 'POST' : 'GET',
			headers: {
				Referer: QQ_ORIGIN + '/',
				'User-Agent': CHROME_USER_AGENT,
				'Content-Type': 'application/json;charset=utf-8',
			},
			body: payload,
		}),
	)

	if (number(data.code) || number(data.retcode))
		throw new Error(
			'QQ Music ' +
				url.pathname +
				' failed (' +
				(number(data.code) || number(data.retcode)) +
				')',
		)

	return data
}

const ENTITIES = new Map([
	['amp', '&'],
	['lt', '<'],
	['gt', '>'],
	['quot', '"'],
	['apos', "'"],
	['nbsp', ' '],
])

export function decodeMusicText(value: string) {
	return value.replace(
		/&(#x[\da-f]+|#\d+|[a-z]+);/gi,
		(entity: string, code: string) => {
			if (!code.startsWith('#')) return ENTITIES.get(code) ?? entity
			const hex = code[1]?.toLowerCase() === 'x'
			const point = Number.parseInt(code.slice(hex ? 2 : 1), hex ? 16 : 10)

			return point <= 0x10ffff ? String.fromCodePoint(point) : entity
		},
	)
}
