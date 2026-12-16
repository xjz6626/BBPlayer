import { createHash } from 'node:crypto'
import { join } from 'node:path'

import { BrowserWindow, safeStorage, session, type Session } from 'electron'

import type { AuthState, BilibiliProfile, YouTubeProfile } from '../shared/ipc'

import {
	BILIBILI_ORIGIN,
	CHROME_USER_AGENT,
	cookiesFromHeader,
	isHost,
	YOUTUBE_MUSIC_ORIGIN,
} from './http'
import type { Logger } from './logger'
import { readOptionalFile, writeAtomic } from './storage'

const BILI_PARTITION = 'persist:bili-auth'
const YTM_PARTITION = 'persist:ytm-auth'
const ENCRYPTED_PREFIX = Buffer.from('VVPlayer\x01')

export interface BilibiliCredentials {
	SESSDATA: string
	bili_jct: string
	DedeUserID: string
	cookie: string
	profile: BilibiliProfile
}

export interface YouTubeCredentials {
	cookie: string
	sapisid: string
	profile: YouTubeProfile
}

export interface BackupCredentials {
	bilibiliCookie?: string
	youtubeAccount?: {
		cookie: string
		sapisid: string
		accountName?: string
		avatarUrl?: string
	}
}

interface Credentials {
	bilibili?: BilibiliCredentials
	youtube?: YouTubeCredentials
}

type JsonValue =
	| string
	| number
	| boolean
	| null
	| JsonValue[]
	| { [key: string]: JsonValue }

function isJsonObject(value: JsonValue): value is { [key: string]: JsonValue } {
	return Object.prototype.toString.call(value) === '[object Object]'
}

function isJsonText(value: JsonValue | undefined): value is string {
	return JSON.stringify(value)?.startsWith('"') ?? false
}

export function buildSapisidHash(
	sapisid: string,
	origin = YOUTUBE_MUSIC_ORIGIN,
) {
	const timestamp = Math.floor(Date.now() / 1000)

	const digest = createHash('sha1')
		.update(`${timestamp} ${sapisid} ${origin}`)
		.digest('hex')

	return `SAPISIDHASH ${timestamp}_${digest}`
}

async function readCookieHeader(browserSession: Session, url: string) {
	const cookies = await browserSession.cookies.get({ url })

	return cookies
		.sort((a, b) => (b.path?.length ?? 0) - (a.path?.length ?? 0))
		.map(({ name, value }) => `${name}=${value}`)
		.join('; ')
}

function readBilibiliCookie(cookie: string) {
	if (/[^\x20-\x7e]/.test(cookie))
		throw new TypeError('Invalid Bilibili cookie header')

	const values = cookiesFromHeader(cookie)
	const SESSDATA = values.get('SESSDATA')
	const bili_jct = values.get('bili_jct')

	if (!SESSDATA || !bili_jct) return null

	return {
		SESSDATA,
		bili_jct,
		DedeUserID: values.get('DedeUserID') ?? '',
		cookie,
	}
}

export class DesktopAuth {
	private readonly file: string
	private credentials: Credentials
	private readonly active = new Set<keyof Credentials>()

	constructor(
		dir: string,
		private readonly log: Logger,
		private readonly verifyBilibili: (
			cookie: string,
		) => Promise<BilibiliProfile | null>,
		private readonly verifyYouTube: (
			cookie: string,
			sapisid: string,
		) => Promise<YouTubeProfile>,
	) {
		this.file = join(dir, 'auth.bin')
		const stored = readOptionalFile(this.file)

		if (!stored) {
			this.credentials = {}

			return
		}

		const encrypted = stored
			.subarray(0, ENCRYPTED_PREFIX.length)
			.equals(ENCRYPTED_PREFIX)

		const json = encrypted
			? safeStorage.decryptString(stored.subarray(ENCRYPTED_PREFIX.length))
			: stored.toString('utf8')

		// SAFETY: save() writes this credential shape to auth.bin.
		this.credentials = JSON.parse(json) as Credentials
	}

	getBilibili() {
		return this.credentials.bilibili
	}

	getYouTube() {
		return this.credentials.youtube
	}

	getState(): AuthState {
		return {
			bilibili: this.credentials.bilibili?.profile ?? null,
			youtube: this.credentials.youtube?.profile ?? null,
		}
	}

	exportCredentialsForBackup(): BackupCredentials {
		const bilibiliCookie = this.credentials.bilibili?.cookie
		const youtube = this.credentials.youtube
		const result: BackupCredentials = {}

		if (bilibiliCookie) result.bilibiliCookie = bilibiliCookie

		if (youtube) {
			result.youtubeAccount = {
				cookie: youtube.cookie,
				sapisid: youtube.sapisid,
				accountName: youtube.profile.name,
			}

			if (youtube.profile.avatarUrl)
				result.youtubeAccount.avatarUrl = youtube.profile.avatarUrl
		}

		return result
	}

	private save(next: Credentials) {
		const json = JSON.stringify(next)

		writeAtomic(
			this.file,
			safeStorage.isEncryptionAvailable()
				? Buffer.concat([ENCRYPTED_PREFIX, safeStorage.encryptString(json)])
				: json,
		)
		this.credentials = next
	}

	private async run(provider: keyof Credentials, action: () => Promise<void>) {
		if (this.active.has(provider))
			throw new Error(`${provider} authentication is already in progress`)
		this.active.add(provider)

		try {
			await action()

			return this.getState()
		} finally {
			this.active.delete(provider)
		}
	}

	importBilibiliCookie(cookie: string) {
		return this.run('bilibili', async () => {
			const credentials = readBilibiliCookie(cookie.trim())

			if (!credentials)
				throw new Error('Bilibili requires SESSDATA and bili_jct')
			await this.saveBilibili(credentials)
		})
	}

	importYouTubeCookieOrJson(input: string) {
		return this.run('youtube', async () => {
			const source = input.trim()
			let cookie = source
			let sapisid = ''

			try {
				// SAFETY: The JSON input is parsed at this external boundary and inspected as JsonValue below.
				const parsed = JSON.parse(source) as JsonValue

				if (Array.isArray(parsed)) {
					cookie = parsed
						.flatMap((entry) => {
							if (
								!isJsonObject(entry) ||
								!isJsonText(entry.name) ||
								!isJsonText(entry.value)
							)
								return []

							return [`${entry.name}=${entry.value}`]
						})
						.join('; ')
				} else if (isJsonObject(parsed)) {
					const object = parsed
					const value = object.cookie ?? object.Cookie

					if (isJsonText(value)) cookie = value

					if (isJsonText(object.sapisid)) sapisid = object.sapisid
				}
			} catch {
				// A raw Cookie header is accepted directly.
			}

			const values = cookiesFromHeader(cookie)
			sapisid ||= values.get('SAPISID') || values.get('__Secure-3PAPISID') || ''

			if (!cookie || !sapisid)
				throw new Error(
					'YouTube Music Cookie requires SAPISID or __Secure-3PAPISID',
				)

			const profile = await this.verifyYouTube(cookie, sapisid)
			this.save({ ...this.credentials, youtube: { cookie, sapisid, profile } })
		})
	}

	private async saveBilibili(
		credentials: Omit<BilibiliCredentials, 'profile'>,
	) {
		const profile = await this.verifyBilibili(credentials.cookie)

		if (!profile) throw new Error('Bilibili session is signed out')

		this.save({
			...this.credentials,
			bilibili: { ...credentials, DedeUserID: String(profile.mid), profile },
		})
	}

	loginBilibili(parent: BrowserWindow) {
		return this.run('bilibili', () =>
			this.openLogin(
				parent,
				BILI_PARTITION,
				'https://passport.bilibili.com/login',
				(browserSession) => readCookieHeader(browserSession, BILIBILI_ORIGIN),
				(cookie) => {
					const credentials = readBilibiliCookie(cookie)

					return credentials
						? async () => {
								const profile = await this.verifyBilibili(cookie)

								if (!profile) throw new Error('Bilibili session is signed out')

								return () =>
									this.save({
										...this.credentials,
										bilibili: {
											...credentials,
											DedeUserID: String(profile.mid),
											profile,
										},
									})
							}
						: null
				},
				['SESSDATA', 'bili_jct'],
				['bilibili.com'],
			),
		)
	}

	loginYouTube(parent: BrowserWindow) {
		return this.run('youtube', () =>
			this.openLogin(
				parent,
				YTM_PARTITION,
				YOUTUBE_MUSIC_ORIGIN,
				(browserSession) =>
					readCookieHeader(
						browserSession,
						`${YOUTUBE_MUSIC_ORIGIN}/youtubei/v1/`,
					),
				(cookie) => {
					const cookies = cookiesFromHeader(cookie)

					const sapisid =
						cookies.get('SAPISID') || cookies.get('__Secure-3PAPISID')

					return sapisid
						? async () => {
								const profile = await this.verifyYouTube(cookie, sapisid)

								return () =>
									this.save({
										...this.credentials,
										youtube: { cookie, sapisid, profile },
									})
							}
						: null
				},
				['SAPISID', '__Secure-3PAPISID'],
				['youtube.com', 'google.com'],
			),
		)
	}

	logoutBilibili() {
		return this.logout('bilibili', BILI_PARTITION)
	}

	logoutYouTube() {
		return this.logout('youtube', YTM_PARTITION)
	}

	private logout(provider: keyof Credentials, partition: string) {
		return this.run(provider, async () => {
			await session
				.fromPartition(partition)
				.clearStorageData({ storages: ['cookies', 'localstorage', 'indexdb'] })
			const next = { ...this.credentials }
			delete next[provider]
			this.save(next)
		})
	}

	private openLogin(
		parent: BrowserWindow,
		partition: string,
		url: string,
		readCookies: (browserSession: Session) => Promise<string>,
		verify: (cookie: string) => (() => Promise<() => void>) | null,
		cookieNames: readonly string[],
		domains: readonly string[],
	) {
		const browserSession = session.fromPartition(partition)

		const window = new BrowserWindow({
			parent,
			width: 880,
			height: 760,
			webPreferences: {
				session: browserSession,
				sandbox: true,
				contextIsolation: true,
			},
		})

		window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }))
		window.webContents.setUserAgent(CHROME_USER_AGENT)

		return new Promise<void>((resolve, reject) => {
			let checking = false
			let lastAttempt = ''
			let triedAt = 0

			const check = async () => {
				if (checking || window.isDestroyed()) return
				checking = true

				try {
					const cookie = await readCookies(browserSession)

					if (
						window.isDestroyed() ||
						(cookie === lastAttempt && Date.now() - triedAt < 10_000)
					)
						return

					const verifyCookie = verify(cookie)

					if (!verifyCookie) return
					lastAttempt = cookie
					triedAt = Date.now()

					const persist = await verifyCookie().catch((error: Error) => {
						this.log(
							'warn',
							'login_verification_failed',
							`${partition}: ${error.message}`,
						)

						return null
					})

					if (!persist || window.isDestroyed()) return

					persist()
					window.close()
					resolve()
				} catch (error) {
					reject(error)

					if (!window.isDestroyed()) window.destroy()
				} finally {
					checking = false
				}
			}

			const onCookie = (
				_event: Electron.Event,
				cookie: Electron.Cookie,
				_cause: string,
				removed: boolean,
			) => {
				const domain = cookie.domain?.replace(/^\./, '') ?? ''

				if (
					!removed &&
					cookieNames.includes(cookie.name) &&
					domains.some((host) => isHost(domain, host))
				)
					void check()
			}

			const timer = setInterval(check, 1500)
			browserSession.cookies.on('changed', onCookie)
			window.webContents.on('did-finish-load', check)
			window.on('closed', () => {
				clearInterval(timer)
				browserSession.cookies.removeListener('changed', onCookie)
				resolve()
			})
			void window.loadURL(url).catch((error: Error) => {
				if (window.isDestroyed() || error.message.includes('ERR_ABORTED'))
					return

				reject(error)
				window.destroy()
			})
		})
	}
}
