import { join } from 'node:path'

import { safeStorage } from 'electron'

import type {
	BackupRestoreMode,
	WebDavBackupFile,
	WebDavConfig,
} from '../shared/ipc'

import { backupFileName, checkRestoreMode, type DesktopBackup } from './backup'
import { readOptionalFile, writeAtomic } from './storage'
import { MAX_ZIP_BYTES } from './zipArchive'

type WebDavConfigInput = Omit<WebDavConfig, 'hasPassword'> & {
	password?: string
}

interface StoredConfig {
	url: string
	username: string
	remoteDir: string
	encryptedPassword?: string
}

const DEFAULT_REMOTE_DIR = '/BBPlayer'

const PROPFIND_BODY =
	'<?xml version="1.0" encoding="utf-8"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getcontentlength/><d:getlastmodified/></d:prop></d:propfind>'

const XML_ENTITY = new Map([
	['amp', '&'],
	['lt', '<'],
	['gt', '>'],
	['quot', '"'],
	['apos', "'"],
])

function decodeXml(text: string) {
	const value = text.trim()
	const cdata = /^<!\[CDATA\[([\s\S]*)\]\]>$/.exec(value)

	if (cdata) return cdata[1]

	return value.replace(
		/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi,
		(_entity: string, name: string) => {
			if (name.startsWith('#x'))
				return String.fromCodePoint(Number.parseInt(name.slice(2), 16))

			if (name.startsWith('#'))
				return String.fromCodePoint(Number(name.slice(1)))

			return XML_ENTITY.get(name) ?? ''
		},
	)
}

function xmlElements(xml: string, tag: string) {
	const element = new RegExp(
		`<((?:[\\w.-]+:)?${tag})(?=[\\s>])[^>]*>([\\s\\S]*?)</\\1\\s*>`,
		'g',
	)

	return Array.from(xml.matchAll(element), (match) => match[2])
}

function xmlText(xml: string, tag: string) {
	return decodeXml(xmlElements(xml, tag)[0] ?? '')
}

function configUrl(input: string) {
	const url = URL.parse(input.trim())

	if (
		!url ||
		(url.protocol !== 'https:' && url.protocol !== 'http:') ||
		url.username ||
		url.password ||
		url.search ||
		url.hash
	)
		throw new TypeError(
			'WebDAV URL must use HTTP or HTTPS and contain no credentials, query or fragment',
		)

	url.pathname = url.pathname.replace(/\/*$/, '/')

	return url
}

function validPathSegment(part: string) {
	if (part === '.' || part === '..' || part.includes('\\')) return false

	for (const char of part) {
		const code = char.charCodeAt(0)

		if (code < 32 || code === 127) return false
	}

	return true
}

function remoteDir(input: string) {
	const segments = (input.trim() || DEFAULT_REMOTE_DIR)
		.split('/')
		.filter(Boolean)

	if (!segments.every(validPathSegment))
		throw new TypeError('Invalid WebDAV directory')

	return `/${segments.join('/')}`
}

function davUrl(base: URL, path: string) {
	const encoded = path.slice(1).split('/').map(encodeURIComponent).join('/')

	return new URL(`./${encoded}`, base)
}

function backupPath(dir: string, fileName: string) {
	return `${dir === '/' ? '' : dir}/${fileName}`
}

function isBackupName(name: string) {
	return (
		/^backup-.+\.(vvplayer|bbplayer)$/i.test(name) &&
		!name.includes('/') &&
		validPathSegment(name)
	)
}

function listedFileName(href: string, directory: URL) {
	const target = URL.parse(href, directory)

	if (
		!target ||
		target.origin !== directory.origin ||
		target.search ||
		target.hash
	)
		return null

	const path = decodeURIComponent(target.pathname)
	const dir = decodeURIComponent(directory.pathname)

	if (!path.startsWith(dir)) return null
	const fileName = path.slice(dir.length)

	return isBackupName(fileName) ? fileName : null
}

async function readLimited(response: Response, limit: number) {
	const chunks: Uint8Array[] = []
	let size = 0

	if (!response.body) throw new Error('WebDAV returned an empty response')

	for await (const chunk of response.body) {
		size += chunk.byteLength

		if (size > limit) throw new Error('WebDAV response size limit exceeded')
		chunks.push(chunk)
	}

	return Buffer.concat(chunks, size)
}

class WebDavConnection {
	constructor(
		private readonly base: URL,
		readonly directory: string,
		private readonly authorization: string,
	) {}

	private async request(
		method: string,
		path: string,
		body?: BodyInit,
		depth?: 0 | 1,
	) {
		const headers = new Headers({ Authorization: this.authorization })

		if (depth !== undefined) {
			headers.set('Depth', String(depth))
			headers.set('Content-Type', 'application/xml; charset=utf-8')
		} else if (body) headers.set('Content-Type', 'application/zip')

		return fetch(davUrl(this.base, path), {
			method,
			headers,
			body,
			redirect: 'error',
			signal: AbortSignal.timeout(60_000),
		})
	}

	private async requireOk(response: Response, operation: string) {
		if (response.ok) return
		await response.body?.cancel()
		throw new Error(`WebDAV ${operation} failed with HTTP ${response.status}`)
	}

	async test() {
		const response = await this.request('PROPFIND', '/', PROPFIND_BODY, 0)
		await this.requireOk(response, 'PROPFIND')
		await response.body?.cancel()

		if (response.status !== 207)
			throw new Error('WebDAV server did not return a multistatus response')
	}

	private async ensureDirectory() {
		let path = ''

		for (const part of this.directory.split('/').filter(Boolean)) {
			path += `/${part}`
			const response = await this.request('MKCOL', path)

			if (response.status === 405) {
				await response.body?.cancel()

				const existing = await this.request(
					'PROPFIND',
					`${path}/`,
					PROPFIND_BODY,
					0,
				)

				await this.requireOk(existing, 'PROPFIND')
				const xml = (await readLimited(existing, 1024 * 1024)).toString('utf8')

				if (
					existing.status !== 207 ||
					!/<(?:[\w.-]+:)?collection(?=[\s/>])/.test(xml)
				)
					throw new Error('WebDAV path is not a collection')
			} else {
				await this.requireOk(response, 'MKCOL')
				await response.body?.cancel()
			}
		}
	}

	async list() {
		const path = this.directory === '/' ? '/' : `${this.directory}/`
		const directory = davUrl(this.base, path)
		const response = await this.request('PROPFIND', path, PROPFIND_BODY, 1)

		if (response.status === 404) {
			await response.body?.cancel()

			return []
		}

		await this.requireOk(response, 'PROPFIND')

		if (response.status !== 207) {
			await response.body?.cancel()
			throw new Error('WebDAV server did not return a multistatus response')
		}

		const xml = (await readLimited(response, 8 * 1024 * 1024)).toString('utf8')
		const files = new Map<string, WebDavBackupFile>()

		for (const entry of xmlElements(xml, 'response')) {
			const href = xmlText(entry, 'href')
			const fileName = listedFileName(href, directory)

			if (!fileName) continue

			const properties = xmlElements(entry, 'propstat').find((item) =>
				/^HTTP\/\S+ 2\d\d\b/.test(xmlText(item, 'status')),
			)

			if (
				properties === undefined ||
				/<(?:[\w.-]+:)?collection(?=[\s/>])/.test(properties)
			)
				continue

			const size = Number(xmlText(properties, 'getcontentlength'))
			const modified = Date.parse(xmlText(properties, 'getlastmodified'))
			files.set(fileName, {
				fileName,
				remotePath: backupPath(this.directory, fileName),
				sizeBytes: Number.isSafeInteger(size) && size >= 0 ? size : 0,
				lastModified: Number.isFinite(modified)
					? new Date(modified).toISOString()
					: null,
			})
		}

		return [...files.values()].sort(
			(a, b) =>
				(b.lastModified ?? '').localeCompare(a.lastModified ?? '') ||
				b.fileName.localeCompare(a.fileName),
		)
	}

	async upload(fileName: string, archive: Buffer) {
		await this.ensureDirectory()

		const response = await this.request(
			'PUT',
			backupPath(this.directory, fileName),
			new Uint8Array(archive),
		)

		await this.requireOk(response, 'PUT')
		await response.body?.cancel()
	}

	async download(path: string) {
		const name = path.split('/').at(-1) ?? ''

		if (!isBackupName(name) || path !== backupPath(this.directory, name))
			throw new TypeError(
				'WebDAV backup path is outside the configured directory',
			)

		const response = await this.request('GET', path)
		await this.requireOk(response, 'GET')

		return readLimited(response, MAX_ZIP_BYTES)
	}
}

export class WebDavBackups {
	private readonly file: string
	private config: StoredConfig

	constructor(
		dataDir: string,
		private readonly backup: DesktopBackup,
	) {
		this.file = join(dataDir, 'webdav.bin')
		const stored = readOptionalFile(this.file)

		// SAFETY: saveConfig() serializes the configuration with encrypted password bytes.
		this.config = stored
			? (JSON.parse(stored.toString('utf8')) as StoredConfig)
			: { url: '', username: '', remoteDir: DEFAULT_REMOTE_DIR }
	}

	getConfig(): WebDavConfig {
		const {
			url,
			username,
			remoteDir: directory,
			encryptedPassword,
		} = this.config

		return {
			url,
			username,
			remoteDir: directory,
			hasPassword: Boolean(encryptedPassword),
		}
	}

	saveConfig(input: WebDavConfigInput) {
		const { username, password } = input
		const url = input.url.trim() ? configUrl(input.url).href : ''
		const directory = remoteDir(input.remoteDir)

		if (
			Object.prototype.toString.call(username) !== '[object String]' ||
			username.includes(':') ||
			(password !== undefined &&
				Object.prototype.toString.call(password) !== '[object String]')
		)
			throw new TypeError('Invalid WebDAV credentials')

		let encryptedPassword = this.config.encryptedPassword

		if (password === '') encryptedPassword = undefined
		else if (password !== undefined) {
			if (!safeStorage.isEncryptionAvailable())
				throw new Error('WebDAV password encryption is unavailable')

			encryptedPassword = safeStorage.encryptString(password).toString('base64')
		}

		const next = { url, username, remoteDir: directory, encryptedPassword }
		writeAtomic(this.file, JSON.stringify(next))
		this.config = next
	}

	private connect() {
		const {
			url,
			username,
			remoteDir: directory,
			encryptedPassword,
		} = this.config

		if (!url) throw new Error('WebDAV URL is missing')

		const password = encryptedPassword
			? safeStorage.decryptString(Buffer.from(encryptedPassword, 'base64'))
			: ''

		const authorization = `Basic ${Buffer.from(`${username}:${password}`).toString('base64')}`

		return new WebDavConnection(configUrl(url), directory, authorization)
	}

	async test() {
		try {
			await this.connect().test()

			return { ok: true, message: 'WebDAV connection successful' }
		} catch (error) {
			return {
				ok: false,
				message: error instanceof Error ? error.message : String(error),
			}
		}
	}

	list() {
		return this.connect().list()
	}

	async upload() {
		const connection = this.connect()
		const fileName = backupFileName()
		const archive = this.backup.exportArchive()
		await connection.upload(fileName, archive)

		return { fileName, sizeBytes: archive.length }
	}

	async restore(path: string, mode: BackupRestoreMode) {
		checkRestoreMode(mode)
		const archive = await this.connect().download(path)

		return {
			imported: true,
			summary: await this.backup.restoreArchive(archive, mode),
		}
	}
}
