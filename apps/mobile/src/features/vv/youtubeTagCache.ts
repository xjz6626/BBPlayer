import {
	parseYouTubePlayerTags,
	type YouTubePlayerTags,
} from '@/features/vv/singerTags'
import {
	isYouTubeResponse,
	type YouTubeResponse,
} from '@/features/youtube/schema'

export const YOUTUBE_TAG_TTL = 30 * 24 * 60 * 60 * 1000
export const YOUTUBE_EMPTY_TAG_TTL = 15 * 60 * 1000
export const YOUTUBE_TAG_CACHE_LIMIT = 500
export const YOUTUBE_TAG_PERSIST_DELAY = 250
const MAX_QUEUED_JOBS = 24

const isEmpty = (tags: YouTubePlayerTags) =>
	!tags.title && !tags.shortDescription && tags.keywords.length === 0

interface TagCacheEntry {
	id: string
	updatedAt: number
	tags: YouTubePlayerTags
}

interface TagCacheDependencies {
	read: () => string | undefined
	write: (value: string) => void
	fetch: (videoId: string) => Promise<YouTubePlayerTags>
	now?: () => number
}

/** A shared queue bounds concurrency across lists, the player and recycled rows. */
export function createYouTubeTagCache(dependencies: TagCacheDependencies) {
	const now = dependencies.now ?? Date.now
	const entries = new Map<string, TagCacheEntry>()
	const pending = new Map<string, Promise<YouTubePlayerTags | undefined>>()
	const failedUntil = new Map<string, number>()
	const queue: { run: () => Promise<void>; drop: () => void }[] = []
	const listeners = new Map<string, Set<() => void>>()
	let active = 0
	let persistTimer: ReturnType<typeof setTimeout> | undefined

	try {
		const parsed: unknown = JSON.parse(dependencies.read() ?? '[]')

		if (Array.isArray(parsed))
			for (const value of parsed) {
				if (!isYouTubeResponse(value)) continue
				const { id, updatedAt, tags } = value

				// oxlint-disable anti-slop/no-runtime-typeof -- Validate persisted JSON before using it as a cache key or timestamp.
				if (
					typeof id !== 'string' ||
					!/^[A-Za-z0-9_-]{11}$/.test(id) ||
					typeof updatedAt !== 'number' ||
					updatedAt > now() ||
					now() - updatedAt >= YOUTUBE_TAG_TTL ||
					!isYouTubeResponse(tags)
				)
					continue
				// oxlint-enable anti-slop/no-runtime-typeof
				const metadata: YouTubeResponse = { videoDetails: tags }
				const parsedTags = parseYouTubePlayerTags(metadata)

				if (isEmpty(parsedTags)) continue
				entries.set(id, {
					id,
					updatedAt,
					tags: parsedTags,
				})
			}
	} catch {
		// Corrupt or old caches are disposable; never delay rendering or playback.
	}

	function notify(id: string) {
		for (const listener of listeners.get(id) ?? []) listener()
	}

	function trim() {
		while (entries.size > YOUTUBE_TAG_CACHE_LIMIT) {
			const first = entries.keys().next().value

			if (first) {
				entries.delete(first)
				notify(first)
			}
		}
	}

	trim()

	function schedulePersist() {
		if (persistTimer !== undefined) return
		// Batch completions off the fetch/render path, with a bounded delay even
		// while a long list keeps filling the cache.
		persistTimer = setTimeout(() => {
			persistTimer = undefined

			try {
				dependencies.write(
					JSON.stringify(
						[...entries.values()].filter(
							(entry) =>
								!isEmpty(entry.tags) &&
								now() - entry.updatedAt < YOUTUBE_TAG_TTL,
						),
					),
				)
			} catch {
				/* Storage failures do not discard usable in-memory metadata. */
			}
		}, YOUTUBE_TAG_PERSIST_DELAY)
	}

	function get(id: string) {
		const entry = entries.get(id)

		if (!entry) return undefined

		const ttl = isEmpty(entry.tags) ? YOUTUBE_EMPTY_TAG_TTL : YOUTUBE_TAG_TTL

		if (now() - entry.updatedAt >= ttl) {
			entries.delete(id)

			return undefined
		}

		entries.delete(id)
		entries.set(id, entry)

		return entry.tags
	}

	function pump() {
		while (active < 2 && queue.length) {
			const job = queue.shift()

			if (!job) break
			active++
			void job.run().finally(() => {
				active--
				pump()
			})
		}
	}

	function load(id: string): Promise<YouTubePlayerTags | undefined> {
		const cached = get(id)

		if (cached) return Promise.resolve(cached)
		const existing = pending.get(id)

		if (existing) return existing

		if (!/^[A-Za-z0-9_-]{11}$/.test(id) || (failedUntil.get(id) ?? 0) > now())
			return Promise.resolve(undefined)

		if (queue.length >= MAX_QUEUED_JOBS) queue.shift()?.drop()

		const promise = new Promise<YouTubePlayerTags | undefined>((resolve) => {
			queue.push({
				drop: () => {
					pending.delete(id)
					resolve(undefined)
				},
				run: async () => {
					try {
						const tags = await dependencies.fetch(id)
						entries.set(id, { id, updatedAt: now(), tags })
						trim()

						schedulePersist()
						notify(id)
						resolve(tags)
					} catch {
						failedUntil.set(id, now() + 5 * 60 * 1000)

						if (failedUntil.size > YOUTUBE_TAG_CACHE_LIMIT)
							failedUntil.delete(failedUntil.keys().next().value ?? '')
						resolve(undefined)
					} finally {
						pending.delete(id)
					}
				},
			})
		})

		pending.set(id, promise)
		pump()

		return promise
	}

	return {
		get,
		load,
		snapshot: get,
		subscribe: (id: string, listener: () => void) => {
			let subscribers = listeners.get(id)

			if (!subscribers) {
				subscribers = new Set()
				listeners.set(id, subscribers)
			}

			subscribers.add(listener)

			return () => {
				subscribers.delete(listener)

				if (subscribers.size === 0) listeners.delete(id)
			}
		},
	}
}
