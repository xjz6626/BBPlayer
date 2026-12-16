import { createHash, randomUUID } from 'node:crypto'
import {
	createWriteStream,
	mkdirSync,
	readdirSync,
	renameSync,
	rmSync,
	statSync,
} from 'node:fs'
import { basename, join } from 'node:path'
import { pipeline } from 'node:stream/promises'

import type { UnifiedTrack } from '@bbplayer/vv-core'

import type { CachedAudioItem } from '../shared/ipc'

import type { UpstreamStream } from './http'
import { readOptionalFile, writeAtomic } from './storage'
import { streamIdentity, trackStreamKey, type StreamKey } from './streamKey'

const AUDIO_EXTENSIONS = new Map([
	['audio/mp4', 'm4a'],
	['audio/webm', 'webm'],
	['audio/flac', 'flac'],
	['audio/x-flac', 'flac'],
	['audio/mpeg', 'mp3'],
	['audio/aac', 'aac'],
	['audio/ogg', 'ogg'],
	['audio/opus', 'opus'],
	['audio/wav', 'wav'],
	['audio/eac3', 'eac3'],
	['video/mp4', 'mp4'],
])

function fileStem(uniqueKey: string) {
	return createHash('sha256').update(uniqueKey).digest('hex').slice(0, 24)
}

export class OfflineCache {
	readonly cacheDir: string
	private readonly indexFile: string
	private readonly entries: Map<string, CachedAudioItem>
	private revision = 0
	private readonly pending = new Map<
		string,
		{ download: Promise<CachedAudioItem>; controller: AbortController }
	>()

	constructor(
		dataDir: string,
		private readonly resolveUpstream: (
			key: StreamKey,
		) => Promise<UpstreamStream>,
	) {
		this.cacheDir = join(dataDir, 'cache', 'audio')
		this.indexFile = join(dataDir, 'cache', 'index.json')
		mkdirSync(this.cacheDir, { recursive: true })
		const index = readOptionalFile(this.indexFile)

		// SAFETY: saveIndex() serializes this locally managed index.
		const items = index
			? (JSON.parse(index.toString('utf8')) as CachedAudioItem[])
			: []

		this.entries = new Map(items.map((item) => [item.uniqueKey, item]))
	}

	private saveIndex() {
		writeAtomic(this.indexFile, JSON.stringify([...this.entries.values()]))
	}

	private getFile(item: CachedAudioItem) {
		const extension =
			AUDIO_EXTENSIONS.get(
				item.mimeType.split(';', 1)[0].trim().toLowerCase(),
			) ?? 'bin'

		return join(this.cacheDir, `${fileStem(item.uniqueKey)}.${extension}`)
	}

	private getExisting(item: CachedAudioItem) {
		const path = this.getFile(item)
		const info = statSync(path, { throwIfNoEntry: false })

		return info?.isFile() && info.size === item.sizeBytes
			? { item, path }
			: null
	}

	lookup(uniqueKey: string | null, key: StreamKey | null) {
		const direct = uniqueKey === null ? undefined : this.entries.get(uniqueKey)

		if (direct) {
			const file = this.getExisting(direct)

			if (file) return file
		}

		if (!key) return null
		const identity = streamIdentity(key)
		const canonical = `${key.source}::${key.id}`

		for (const item of this.entries.values()) {
			if (item === direct) continue
			const stored = trackStreamKey(item.track)

			if (
				streamIdentity(stored) === identity ||
				(key.cid === undefined &&
					key.source === stored.source &&
					key.id === stored.id &&
					item.uniqueKey === canonical)
			) {
				const file = this.getExisting(item)

				if (file) return file
			}
		}

		return null
	}

	list() {
		const items: CachedAudioItem[] = []
		let totalBytes = 0

		for (const item of this.entries.values()) {
			if (!this.getExisting(item)) continue
			items.push(item)
			totalBytes += item.sizeBytes
		}

		items.sort((a, b) => b.downloadedAt - a.downloadedAt)

		return { items, totalBytes, cacheDir: this.cacheDir }
	}

	downloadTrack(track: UnifiedTrack) {
		const { uniqueKey } = track
		const entry = this.entries.get(uniqueKey)

		if (entry && this.getExisting(entry)) return Promise.resolve(entry)

		const running = this.pending.get(uniqueKey)

		if (running) return running.download

		const controller = new AbortController()

		const download = this.download(track, controller.signal).finally(() => {
			if (this.pending.get(uniqueKey)?.controller === controller)
				this.pending.delete(uniqueKey)
		})

		this.pending.set(uniqueKey, { download, controller })

		return download
	}

	async downloadTracks(tracks: UnifiedTrack[]) {
		const failed: { title: string; error: string }[] = []
		let succeeded = 0
		let skipped = 0
		const revision = this.revision

		for (const [index, track] of tracks.entries()) {
			if (revision !== this.revision) {
				skipped += tracks.length - index
				break
			}

			const entry = this.entries.get(track.uniqueKey)

			if (
				(entry && this.getExisting(entry)) ||
				this.pending.has(track.uniqueKey)
			) {
				skipped++
				continue
			}

			try {
				await this.downloadTrack(track)
				succeeded++
			} catch (error) {
				failed.push({
					title: track.title,
					error: error instanceof Error ? error.message : String(error),
				})
			}
		}

		return { succeeded, skipped, failed }
	}

	private async download(track: UnifiedTrack, signal: AbortSignal) {
		const stream = await this.resolveUpstream(trackStreamKey(track))
		const headers = new Headers(stream.headers)
		headers.set('Accept-Encoding', 'identity')

		const response = await fetch(stream.url, {
			headers,
			signal: AbortSignal.any([signal, AbortSignal.timeout(30 * 60_000)]),
		})

		if (response.status !== 200 || !response.body) {
			await response.body?.cancel()
			throw new Error(`Audio download returned HTTP ${response.status}`)
		}

		const temporary = join(this.cacheDir, `${randomUUID()}.part`)

		try {
			await pipeline(
				response.body,
				createWriteStream(temporary, { flags: 'wx' }),
				{ signal },
			)
			signal.throwIfAborted()
			const sizeBytes = statSync(temporary).size

			if (sizeBytes === 0) throw new Error('Audio download is empty')

			const item: CachedAudioItem = {
				uniqueKey: track.uniqueKey,
				track,
				fileName: '',
				sizeBytes,
				mimeType: stream.mimeType,
				durationSec: stream.duration || track.duration,
				downloadedAt: Date.now(),
			}

			const path = this.getFile(item)
			item.fileName = basename(path)
			const previous = this.entries.get(item.uniqueKey)

			renameSync(temporary, path)
			this.entries.set(item.uniqueKey, item)

			try {
				this.saveIndex()
			} catch (error) {
				if (previous) this.entries.set(item.uniqueKey, previous)
				else this.entries.delete(item.uniqueKey)
				rmSync(path, { force: true })
				throw error
			}

			if (previous && this.getFile(previous) !== path)
				rmSync(this.getFile(previous), { force: true })

			return item
		} finally {
			rmSync(temporary, { force: true })
		}
	}

	remove(uniqueKey: string) {
		this.pending.get(uniqueKey)?.controller.abort()
		this.pending.delete(uniqueKey)
		const item = this.entries.get(uniqueKey)

		if (!item) return
		const path = this.getFile(item)
		this.entries.delete(uniqueKey)

		try {
			this.saveIndex()
		} catch (error) {
			this.entries.set(uniqueKey, item)
			throw error
		}

		rmSync(path, { force: true })
	}

	clear() {
		writeAtomic(this.indexFile, '[]')
		this.revision++
		this.entries.clear()

		for (const { controller } of this.pending.values()) controller.abort()
		this.pending.clear()

		for (const name of readdirSync(this.cacheDir)) {
			if (/^[a-f0-9]{24}\.[a-z0-9]+$/.test(name))
				rmSync(join(this.cacheDir, name), { force: true })
		}
	}
}
