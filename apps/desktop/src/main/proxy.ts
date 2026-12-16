import { randomBytes } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { open } from 'node:fs/promises'
import {
	createServer,
	type IncomingMessage,
	type ServerResponse,
} from 'node:http'
import type { AddressInfo } from 'node:net'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'

import type { UnifiedTrack } from '@bbplayer/vv-core'

import type { StreamResult } from '../shared/ipc'

import {
	BILIBILI_ORIGIN,
	CHROME_USER_AGENT,
	isHost,
	type UpstreamStream,
} from './http'
import type { Logger } from './logger'
import type { OfflineCache } from './offlineCache'
import {
	parseStreamKey,
	streamIdentity,
	trackStreamKey,
	type StreamKey,
} from './streamKey'

const HOST = '127.0.0.1'
const IMAGE_LIMIT = 200
const IMAGE_BYTES_LIMIT = 8 * 1024 * 1024
const STREAM_LIMIT = 200

const STREAM_HEADERS = [
	'Content-Type',
	'Content-Range',
	'Accept-Ranges',
	'Content-Length',
]

interface ImageData {
	type: string
	body: Buffer
}

function bilibiliImage(hostname: string) {
	return ['hdslb.com', 'bilibili.com', 'biliimg.com'].some((domain) =>
		isHost(hostname, domain),
	)
}

function checkImageUrl(input: string): URL {
	const url = URL.parse(input.replace(/^(?:http:)?\/\//, 'https://'))

	if (
		!url ||
		url.protocol !== 'https:' ||
		url.port ||
		url.username ||
		url.password ||
		!(
			bilibiliImage(url.hostname) ||
			['ytimg.com', 'googleusercontent.com', 'ggpht.com'].some((domain) =>
				isHost(url.hostname, domain),
			)
		)
	)
		throw new TypeError('Unsupported image host')

	url.hash = ''

	return url
}

function remember<K, V>(cache: Map<K, V>, key: K, value: V, limit: number) {
	cache.delete(key)
	cache.set(key, value)

	if (cache.size > limit) {
		const oldest = cache.keys().next()

		if (!oldest.done) cache.delete(oldest.value)
	}
}

async function downloadImage(
	initial: URL,
	signal: AbortSignal,
): Promise<ImageData> {
	let url = initial
	const timeout = AbortSignal.any([signal, AbortSignal.timeout(15_000)])

	for (let attempt = 0; attempt < 5; attempt++) {
		const headers = new Headers({ 'User-Agent': CHROME_USER_AGENT })

		if (bilibiliImage(url.hostname)) headers.set('Referer', BILIBILI_ORIGIN)

		const response = await fetch(url, {
			headers,
			redirect: 'manual',
			signal: timeout,
		})

		const location = response.headers.get('Location')

		if (location && response.status >= 300 && response.status < 400) {
			await response.body?.cancel()
			url = checkImageUrl(new URL(location, url).href)
			continue
		}

		const type = response.headers.get('Content-Type') ?? ''

		if (
			!response.ok ||
			!response.body ||
			!/^image\/(?:avif|gif|jpeg|png|webp|bmp|x-icon|vnd\.microsoft\.icon)\b/i.test(
				type,
			)
		) {
			await response.body?.cancel()
			throw new Error(
				`Image upstream returned ${response.status} or an unsupported media type`,
			)
		}

		const chunks: Uint8Array[] = []
		let bytes = 0

		for await (const chunk of response.body) {
			bytes += chunk.byteLength

			if (bytes > IMAGE_BYTES_LIMIT)
				throw new Error('Image exceeds the proxy size limit')
			chunks.push(chunk)
		}

		return { type, body: Buffer.concat(chunks, bytes) }
	}

	throw new Error('Image upstream redirected too many times')
}

interface ByteRange {
	start: number
	end: number
}

function parseRanges(header: string | undefined, size: number) {
	if (!header || !/^bytes=/i.test(header)) return null

	const ranges: ByteRange[] = []

	for (const specifier of header.slice(6).split(',')) {
		const match = /^(\d*)-(\d*)$/.exec(specifier.trim())

		if (!match || (!match[1] && !match[2])) return []

		if (size === 0) continue

		const suffix = !match[1]

		const start = suffix
			? Math.max(0, size - Number(match[2]))
			: Number(match[1])

		const end =
			suffix || !match[2] ? size - 1 : Math.min(size - 1, Number(match[2]))

		if (start <= end) ranges.push({ start, end })
	}

	// Ignore excessively fragmented Range requests.
	return ranges.length > 16 ? null : ranges
}

async function serveCachedAudio(
	path: string,
	size: number,
	mimeType: string,
	header: string | undefined,
	response: ServerResponse,
	signal: AbortSignal,
) {
	const file = await open(path, 'r').catch((error: NodeJS.ErrnoException) => {
		if (error.code === 'ENOENT') return null
		throw error
	})

	if (!file) return false

	try {
		const ranges = parseRanges(header, size)
		response.setHeader('Accept-Ranges', 'bytes')

		if (ranges?.length === 0) {
			response.writeHead(416, { 'Content-Range': `bytes */${size}` }).end()

			return true
		}

		const contentRange = ({ start, end }: ByteRange) =>
			`bytes ${start}-${end}/${size}`

		const read = (range?: ByteRange) =>
			createReadStream(path, {
				fd: file,
				autoClose: false,
				start: 0,
				...range,
			})

		if (!ranges) {
			response.writeHead(200, {
				'Content-Type': mimeType,
				'Content-Length': size,
			})
			await pipeline(read(), response, { signal })
		} else if (ranges.length === 1) {
			const [range] = ranges
			response.writeHead(206, {
				'Content-Type': mimeType,
				'Content-Range': contentRange(range),
				'Content-Length': range.end - range.start + 1,
			})
			await pipeline(read(range), response, { signal })
		} else {
			const boundary = randomBytes(16).toString('hex')

			async function* parts() {
				for (const range of ranges ?? []) {
					yield `--${boundary}\r\nContent-Type: ${mimeType}\r\nContent-Range: ${contentRange(range)}\r\n\r\n`
					yield* read(range)
					yield '\r\n'
				}

				yield `--${boundary}--\r\n`
			}

			response.writeHead(206, {
				'Content-Type': `multipart/byteranges; boundary=${boundary}`,
			})
			await pipeline(Readable.from(parts()), response, { signal })
		}

		return true
	} finally {
		await file.close()
	}
}

export class MediaProxy {
	private readonly token = randomBytes(32).toString('hex')
	private readonly server = createServer((request, response) => {
		const abort = new AbortController()
		response.on('close', () => abort.abort())
		void this.handle(request, response, abort.signal).catch((error: Error) => {
			if (abort.signal.aborted) return

			this.log('warn', 'media_proxy_failed', error.message)

			if (response.headersSent) response.destroy()
			else response.writeHead(502).end('Upstream request failed')
		})
	})
	private readonly streams = new Map<string, Promise<UpstreamStream>>()
	private readonly images = new Map<string, ImageData>()
	private port = 0

	constructor(
		private readonly resolveUpstream: (
			key: StreamKey,
		) => Promise<UpstreamStream>,
		private readonly offlineCache: OfflineCache,
		private readonly log: Logger,
	) {}

	async start() {
		await new Promise<void>((resolve, reject) => {
			this.server.once('error', reject)
			this.server.listen(0, HOST, () => {
				this.server.removeListener('error', reject)
				resolve()
			})
		})

		// SAFETY: listen(0, HOST) binds a TCP socket rather than a pipe.
		const address = this.server.address() as AddressInfo | null

		if (!address) throw new Error('Media proxy has no TCP address')

		this.port = address.port
		this.server.on('error', (error) =>
			this.log('error', 'media_proxy_server_failed', error.message),
		)
	}

	stop() {
		this.server.close()
		this.server.closeAllConnections()
	}

	clearStreams() {
		this.streams.clear()
	}

	private localUrl(path: string, params: URLSearchParams) {
		params.set('token', this.token)

		return `http://${HOST}:${this.port}${path}?${params}`
	}

	imageUrl(input: string) {
		const url = checkImageUrl(input)

		return this.localUrl('/image', new URLSearchParams({ url: url.href }))
	}

	async resolveTrack(track: UnifiedTrack): Promise<StreamResult> {
		const key = trackStreamKey(track)

		const params = new URLSearchParams({
			source: key.source,
			id: key.id,
			uniqueKey: track.uniqueKey,
		})

		if (key.cid !== undefined) params.set('cid', String(key.cid))

		const cached = this.offlineCache.lookup(track.uniqueKey, key)?.item

		const stream = cached
			? { duration: cached.durationSec, mimeType: cached.mimeType }
			: await this.resolve(key)

		return {
			url: this.localUrl('/audio', params),
			duration: stream.duration || track.duration,
			mimeType: stream.mimeType,
		}
	}

	private async resolve(
		identity: StreamKey,
		expired?: UpstreamStream,
	): Promise<UpstreamStream> {
		const key = streamIdentity(identity)
		const cached = this.streams.get(key)

		if (cached) {
			const stream = await cached

			if (stream !== expired && stream.expiresAt > Date.now() + 30_000) {
				if (this.streams.get(key) === cached)
					remember(this.streams, key, cached, STREAM_LIMIT)

				return stream
			}

			if (this.streams.get(key) !== cached)
				return this.resolve(identity, expired)
		}

		const pending = this.resolveUpstream(identity)

		remember(this.streams, key, pending, STREAM_LIMIT)

		try {
			return await pending
		} catch (error) {
			if (this.streams.get(key) === pending) this.streams.delete(key)
			throw error
		}
	}

	private async handle(
		request: IncomingMessage,
		response: ServerResponse,
		signal: AbortSignal,
	) {
		const url = new URL(request.url ?? '/', `http://${HOST}:${this.port}`)

		if (request.method !== 'GET') {
			response.writeHead(405, { Allow: 'GET' }).end()

			return
		}

		if (url.searchParams.get('token') !== this.token) {
			response.writeHead(403).end()

			return
		}

		response.setHeader('Access-Control-Allow-Origin', '*')
		response.setHeader(
			'Access-Control-Expose-Headers',
			STREAM_HEADERS.join(', '),
		)
		response.setHeader('X-Content-Type-Options', 'nosniff')

		if (url.pathname === '/audio') {
			const key = parseStreamKey(url.searchParams)
			const uniqueKey = url.searchParams.get('uniqueKey')
			const cached = this.offlineCache.lookup(uniqueKey, key)

			if (
				cached &&
				(await serveCachedAudio(
					cached.path,
					cached.item.sizeBytes,
					cached.item.mimeType,
					request.headers.range,
					response,
					signal,
				))
			)
				return

			if (!key) {
				response.writeHead(400).end('Invalid stream ID')

				return
			}

			await this.serveAudio(key, request.headers.range, response, signal)

			return
		}

		if (url.pathname === '/image') {
			await this.serveImage(url.searchParams.get('url') ?? '', response, signal)

			return
		}

		response.writeHead(404).end()
	}

	private async serveAudio(
		key: StreamKey,
		range: string | undefined,
		response: ServerResponse,
		signal: AbortSignal,
	) {
		const load = async (stream: UpstreamStream) => {
			const headers = new Headers(stream.headers)
			headers.set('Accept-Encoding', 'identity')

			if (range) headers.set('Range', range)

			const timeout = new AbortController()
			const timer = setTimeout(() => timeout.abort(), 15_000)

			try {
				return await fetch(stream.url, {
					headers,
					signal: AbortSignal.any([signal, timeout.signal]),
				})
			} finally {
				clearTimeout(timer)
			}
		}

		let stream = await this.resolve(key)
		let upstream = await load(stream)

		if (upstream.status === 403 || upstream.status === 410) {
			await upstream.body?.cancel()
			stream = await this.resolve(key, stream)
			upstream = await load(stream)
		}

		if (!upstream.ok || !upstream.body) {
			await upstream.body?.cancel()
			const contentRange = upstream.headers.get('Content-Range')

			if (upstream.status === 416 && contentRange)
				response.setHeader('Content-Range', contentRange)
			response.writeHead(upstream.status === 416 ? 416 : 502).end()

			return
		}

		for (const name of STREAM_HEADERS) {
			const value = upstream.headers.get(name)

			if (value) response.setHeader(name, value)
		}

		if (!response.hasHeader('Content-Type'))
			response.setHeader('Content-Type', stream.mimeType)
		response.writeHead(upstream.status)
		await pipeline(upstream.body, response, { signal })
	}

	private async serveImage(
		input: string,
		response: ServerResponse,
		signal: AbortSignal,
	) {
		let url: URL

		try {
			url = checkImageUrl(input)
		} catch (error) {
			if (!(error instanceof TypeError)) throw error
			response.writeHead(400).end(error.message)

			return
		}

		const image =
			this.images.get(url.href) ?? (await downloadImage(url, signal))

		remember(this.images, url.href, image, IMAGE_LIMIT)
		response
			.writeHead(200, {
				'Content-Type': image.type,
				'Content-Length': image.body.byteLength,
				'Cache-Control': 'private, max-age=3600',
			})
			.end(image.body)
	}
}
