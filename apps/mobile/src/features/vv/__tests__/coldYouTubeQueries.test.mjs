import assert from 'node:assert/strict'
import test from 'node:test'

import { tsModuleLoader } from '../../../test/loadTsModule.mjs'

for (const { label, account } of [
	{ label: 'unresolved', account: undefined },
	{ label: 'guest', account: null },
	{ label: 'signed in', account: { revision: 'account-a' } },
]) {
	void test(`cold YouTube queries wait for identity: ${label}`, async () => {
		const requests = []
		const refreshes = []

		const result = {
			data: undefined,
			isPending: true,
			isFetching: false,
		}

		const query = (config) => {
			requests.push(config)

			return {
				...result,
				refetch: async () => refreshes.push(config.span.name),
			}
		}

		const load = tsModuleLoader({
			react: { useMemo: (fn) => fn() },
			'react-native': { Platform: { OS: 'android' } },
			'@bbplayer/orpheus': { Orpheus: {} },
			'@/features/youtube/api': { youtubeCloudKey: ['youtube', 'cloud'] },
			'@/features/youtube/YouTubeAccountDialog': {
				useYouTubeAccount: () => ({ data: account }),
			},
			'@/features/vv/tasteProfile': {
				EMPTY_TASTE_PROFILE: { topTagIds: [], topArtistNames: new Set() },
				useLocalTasteProfile: () => ({ refetch: async () => {} }),
			},
			'@/hooks/queries/bilibili/recommendation': {
				useBilibiliMusicRecommendations: () => result,
			},
			'@/hooks/queries/bilibili/weekly': {
				weeklyVocalRankQueryKey: ['weekly'],
			},
			'@/hooks/utils/useTracedQuery': {
				useTracedQuery: query,
				useTracedInfiniteQuery: query,
			},
			'@/lib/services/weeklyVocalRank': {},
			'@/lib/api/bilibili/api': {},
		})

		load('features/youtube/search.ts').useYouTubeMusicSearch('初音ミク')

		const tagFeed = load('features/vv/discover.ts').useVVTagDiscover(
			{ id: 'miku', youtubeQuery: '初音ミク' },
			'totalrank',
			'youtube',
		)

		const recommendations = load(
			'features/vv/recommendations.ts',
		).useVVRecommendationsInfinite('all', 'youtube')

		const enabled = requests.filter((config) => config.enabled)
		const identityResolved = account !== undefined
		assert.equal(enabled.length, identityResolved ? 4 : 0)

		await tagFeed.refetch()
		await recommendations.refetch()
		assert.equal(refreshes.length, identityResolved ? 3 : 0)

		if (account === null)
			assert(enabled.every((config) => config.queryKey.includes('guest')))

		if (account)
			assert(
				enabled.every((config) => config.queryKey.includes(account.revision)),
			)
	})
}
