import type { Span } from '@sentry/react-native'
import { type as arkType } from 'arktype'
import * as Application from 'expo-application'
import Constants from 'expo-constants'
import { err, ok, ResultAsync, type Result } from 'neverthrow'
import { fetch, prefetchOnAppStart } from 'react-native-nitro-fetch'

import { traceOperationResult, traceSpan } from '@/lib/tracing'

const nightlyManifest = arkType({
	buildCommit: 'string',
	version: 'string',
	notes: 'string',
	'listed_notes?': 'string[]',
	url: 'string',
	downloads: { android: { '[string]': 'string' } },
	forced: 'boolean',
})

const UPDATE_PREFETCH_KEY = 'update-manifest'
const UPDATE_REQUEST_TIMEOUT_MS = 15_000

export interface ReleaseInfo {
	buildCommit?: string
	version: string
	notes: string
	listed_notes?: string[]
	url: string
	downloads?: UpdateDownloads
	forced: boolean
}

export interface UpdateDownloads {
	android?: Record<string, string>
}

export interface UpdateManifest {
	version: string
	notes?: string
	listed_notes?: string[]
	url: string
	downloads?: UpdateDownloads
	forced?: boolean
}

interface UpdateSourceConfig {
	buildCommit?: string
	updateReleaseTag?: string
	updateRepository?: string
}

interface UpdateCheckOptions {
	forceRefresh?: boolean
}

type UpdateManifestHeaders = {
	Accept: string
	prefetchKey?: string
}

const getUpdateSourceConfig = (): UpdateSourceConfig => {
	const extra = Constants?.expoConfig?.extra as UpdateSourceConfig | undefined

	return extra ?? {}
}

export function registerUpdatePrefetch(): void {
	const manifestUrl = getManifestUrl()

	if (!manifestUrl) return
	void prefetchOnAppStart(manifestUrl, {
		prefetchKey: UPDATE_PREFETCH_KEY,
		timeoutMs: UPDATE_REQUEST_TIMEOUT_MS,
	})
}

const getManifestUrl = (): string | undefined => {
	const { updateRepository, updateReleaseTag } = getUpdateSourceConfig()

	if (!updateRepository || !updateReleaseTag) return undefined

	return `https://github.com/${updateRepository}/releases/download/${encodeURIComponent(updateReleaseTag)}/nightly-update.json`
}

const normalizeVersion = (v?: string | null): string => {
	if (!v) return '0.0.0'

	return v.startsWith('v') ? v.slice(1) : v
}

export const compareSemver = (a: string, b: string): number => {
	const pa = normalizeVersion(a)
		.split('.')
		.map((n) => parseInt(n, 10) || 0)

	const pb = normalizeVersion(b)
		.split('.')
		.map((n) => parseInt(n, 10) || 0)

	for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
		const ai = pa[i] ?? 0
		const bi = pb[i] ?? 0

		if (ai > bi) return 1

		if (ai < bi) return -1
	}

	return 0
}

export function fetchLatestRelease(
	options: UpdateCheckOptions = {},
): ResultAsync<ReleaseInfo, Error> {
	return traceOperationResult(
		{ name: 'update.check', op: 'task' },
		(span) => new ResultAsync(fetchLatestReleaseImpl(span, options)),
	)
}

async function fetchLatestReleaseImpl(
	span: Span,
	options: UpdateCheckOptions,
): Promise<Result<ReleaseInfo, Error>> {
	const controller = new AbortController()
	let timeoutId: ReturnType<typeof setTimeout> | undefined

	try {
		const manifestUrl = getManifestUrl()

		if (!manifestUrl) {
			return err(new Error('未在 app.config 中配置更新渠道 updateManifestUrl'))
		}

		// 等待已有原生预取时，单独取消本次请求不一定会结束等待。
		const timeout = new Promise<never>((_, reject) => {
			timeoutId = setTimeout(() => {
				reject(new Error('检查更新超时，请检查网络后重试'))
				controller.abort()
			}, UPDATE_REQUEST_TIMEOUT_MS)
		})

		const releaseInfo = await Promise.race([
			fetchReleaseManifest(manifestUrl, span, options, controller.signal),
			timeout,
		])

		return ok(releaseInfo)
	} catch (e) {
		return err(e instanceof Error ? e : new Error(String(e)))
	} finally {
		if (timeoutId !== undefined) clearTimeout(timeoutId)
	}
}

async function fetchReleaseManifest(
	manifestUrl: string,
	span: Span,
	options: UpdateCheckOptions,
	signal: AbortSignal,
): Promise<ReleaseInfo> {
	const headers: UpdateManifestHeaders = { Accept: 'application/json' }

	if (!options.forceRefresh) headers.prefetchKey = UPDATE_PREFETCH_KEY

	const res = await traceSpan(
		span,
		{ name: 'GET update-manifest', op: 'http.client' },
		() =>
			fetch(manifestUrl, {
				cache: 'no-store',
				signal,
				timeoutMs: UPDATE_REQUEST_TIMEOUT_MS,
				headers,
			}),
	)

	if (!res.ok) {
		throw new Error(`拉取更新信息: ${res.status} ${res.statusText}`)
	}

	const releaseInfo = nightlyManifest(await res.json())

	if (
		releaseInfo instanceof arkType.errors ||
		Object.keys(releaseInfo.downloads.android).length === 0
	) {
		throw new Error('Nightly 更新清单格式错误')
	}

	return releaseInfo
}

/**
 * 检查是否有新版本
 * @returns 如果没有新的版本，返回的 update 为 null
 */
export async function checkForAppUpdate(
	options: UpdateCheckOptions = {},
): Promise<
	Result<{ update: ReleaseInfo | null; currentVersion: string }, Error>
> {
	const currentVersion = normalizeVersion(
		Application.nativeApplicationVersion ?? '0.0.0',
	)

	const latest = await fetchLatestRelease(options)

	if (latest.isErr()) return err(latest.error)
	const info = latest.value

	const currentBuildCommit = getUpdateSourceConfig().buildCommit?.toLowerCase()

	if (info.buildCommit) {
		if (currentBuildCommit === info.buildCommit.toLowerCase()) {
			return ok({ update: null, currentVersion })
		}

		return ok({ update: info, currentVersion })
	}

	if (compareSemver(info.version, currentVersion) <= 0) {
		return ok({ update: null, currentVersion })
	}

	return ok({ update: info, currentVersion })
}
