import assert from 'node:assert/strict'
import test from 'node:test'

import { QueryClient, QueryObserver } from '@tanstack/react-query'

import { tsModuleLoader } from '../../../test/loadTsModule.mjs'

const song = {
	kind: 'song',
	videoId: '00000000001',
	title: 'Song',
	artistName: 'Artist',
}

const cloud = ['youtube-music', 'account']
const tick = () => new Promise(setImmediate)

void test('confirmed favorites patch cached collection songs immediately without refetching feeds', async (t) => {
	const client = new QueryClient({
		defaultOptions: {
			queries: { retry: false, gcTime: Infinity, staleTime: 2 * 60 * 1000 },
		},
	})

	t.after(() => client.clear())

	const { updateYouTubeFavoriteCache } = tsModuleLoader()(
		'features/youtube/favoriteCache.ts',
	)

	const cachedSong = { ...song, likeStatus: 'INDIFFERENT' }
	const otherSong = { ...cachedSong, videoId: '00000000002' }
	const collectionKey = [...cloud, 'account-a', 'collection', 'album', '']
	const page = { items: [cachedSong, otherSong], continuation: 'next' }
	const otherPage = { items: [otherSong], continuation: null }
	const collection = { pages: [page, otherPage], pageParams: [null, 'next'] }
	const unaffectedKey = [...cloud, 'account-a', 'collection', 'other', '']
	const otherAccountKey = [...cloud, 'account-b', 'collection', 'album', '']

	const fixtures = [
		[collectionKey, collection, (data) => data.pages[0].items[0]],
		[[...cloud, 'account-a', 'song'], cachedSong, (data) => data],
		[[...cloud, 'account-a', 'array'], [cachedSong], (data) => data[0]],
		[
			[...cloud, 'account-a', 'FEmusic_home'],
			{ items: [cachedSong], shelves: [{ items: [cachedSong] }] },
			(data) => data.shelves[0].items[0],
		],
		[
			[...cloud, 'account-a', 'rich-search', 'Song'],
			{ songs: [cachedSong] },
			(data) => data.songs[0],
		],
	]

	const unaffected = { pages: [otherPage], pageParams: [null] }

	const queries = [
		...fixtures,
		[unaffectedKey, unaffected],
		[otherAccountKey, collection],
	]

	let fetches = 0

	for (const [queryKey, data] of queries) {
		client.setQueryData(queryKey, data)

		// oxlint-disable-next-line @tanstack/query/exhaustive-deps -- The counter observes test fetches; it is not request identity.
		const observer = new QueryObserver(client, {
			queryKey,
			queryFn: () => {
				fetches++

				return data
			},
		})

		t.after(observer.subscribe(() => {}))
	}

	const unaffectedState = client.getQueryState(unaffectedKey)
	assert.equal(fetches, 0)

	updateYouTubeFavoriteCache(client, 'account-a', song, true)
	const updated = client.getQueryData(collectionKey)
	assert.equal(updated.pages[0].items[0].likeStatus, 'LIKE')
	assert.notEqual(updated, collection)
	assert.notEqual(updated.pages[0], page)
	assert.equal(updated.pages[0].items[1], otherSong)
	assert.equal(updated.pages[1], otherPage)
	assert.equal(updated.pageParams, collection.pageParams)
	assert.equal(collection.pages[0].items[0].likeStatus, 'INDIFFERENT')

	for (const [queryKey, previous, getSong] of fixtures) {
		const current = client.getQueryData(queryKey)
		assert.equal(getSong(current).likeStatus, 'LIKE')
		assert.equal(getSong(previous).likeStatus, 'INDIFFERENT')
		assert.equal(client.getQueryState(queryKey).isInvalidated, false)
	}

	assert.equal(
		client.getQueryData([...cloud, 'account-a', 'FEmusic_home']).items[0]
			.likeStatus,
		'LIKE',
	)
	assert.equal(client.getQueryState(unaffectedKey), unaffectedState)
	assert.equal(client.getQueryData(otherAccountKey), collection)

	updateYouTubeFavoriteCache(client, 'account-a', song, true)
	assert.equal(client.getQueryData(collectionKey), updated)
	updateYouTubeFavoriteCache(client, 'account-a', song, false)

	for (const [queryKey, , getSong] of fixtures)
		assert.equal(
			getSong(client.getQueryData(queryKey)).likeStatus,
			'INDIFFERENT',
		)
	await tick()
	assert.equal(fetches, 0)
})

void test('confirmed favorites update song cache immediately and refetch only that account’s affected queries', async () => {
	const client = new QueryClient({
		defaultOptions: {
			queries: { retry: false, gcTime: Infinity, staleTime: Infinity },
		},
	})

	const { updateYouTubeFavoriteCache } = tsModuleLoader()(
		'features/youtube/favoriteCache.ts',
	)

	const key = [...cloud, 'account-a', 'VLLM']

	const unrelated = [
		[...cloud, 'account-b', 'VLLM'],
		[...cloud, 'account-a', 'FEmusic_home'],
		[...cloud, 'subscribed-artists', 'account-a'],
		[...cloud, 'player-song', 'account-a', '00000000002'],
	]

	for (const queryKey of [key, ...unrelated])
		client.setQueryData(queryKey, { untouched: true })
	const collectionKey = [...cloud, 'account-a', 'collection', 'VLLM', '']
	client.setQueryData(collectionKey, { items: [] })
	let finish
	let calls = 0

	// oxlint-disable-next-line @tanstack/query/exhaustive-deps -- The counter observes test fetches; it is not request identity.
	const observer = new QueryObserver(client, {
		queryKey: key,
		queryFn: () => {
			calls++

			return new Promise((resolve) => {
				finish = resolve
			})
		},
	})

	const unsubscribe = observer.subscribe(() => {})
	assert.equal(calls, 0)
	assert.equal(
		updateYouTubeFavoriteCache(client, 'account-a', song, true),
		undefined,
	)
	assert.equal(
		client.getQueryData([...cloud, 'player-song', 'account-a', song.videoId])
			.likeStatus,
		'LIKE',
	)
	assert.equal(calls, 1)
	assert.equal(observer.getCurrentResult().isFetching, true)
	assert.equal(client.getQueryState(collectionKey).isInvalidated, true)

	for (const queryKey of unrelated)
		assert.equal(client.getQueryState(queryKey).isInvalidated, false)
	finish({ refreshed: true })
	await tick()
	updateYouTubeFavoriteCache(client, 'account-a', song, false)
	assert.equal(
		client.getQueryData([...cloud, 'player-song', 'account-a', song.videoId])
			.likeStatus,
		'INDIFFERENT',
	)
	finish({ refreshed: true })
	await tick()
	unsubscribe()
	client.clear()
})

void test('unified favorite action completes while background invalidations remain pending', async () => {
	const client = new QueryClient({
		defaultOptions: { queries: { gcTime: Infinity } },
	})

	const invalidations = []
	client.invalidateQueries = (filters) => {
		invalidations.push(filters.queryKey)

		return new Promise(() => {})
	}

	const states = []
	let mutation
	const account = { revision: 'account-a' }
	const appState = { bilibiliUserInfo: undefined }
	const store = (selector) => selector(appState)
	store.getState = () => appState

	const load = tsModuleLoader({
		'@tanstack/react-query': { useQueryClient: () => client },
		'expo-router': { router: {} },
		react: {
			useState: (initial) => {
				const slot = states.length
				states.push(initial)

				return [
					initial,
					(value) => {
						states[slot] = value(states[slot])
					},
				]
			},
		},
		'react-native': { Platform: { OS: 'android' }, Linking: {} },
		'@/features/vv/playerTargets': {},
		'@/features/vv/radio': {},
		'@/features/vv/trackPersistence': {},
		'@/features/youtube/api': {
			getYouTubeAccount: async () => account,
			likeYouTubeSong: async () => {},
			youtubeAccountKey: ['youtube-account'],
		},
		'@/hooks/queries/bilibili/favorite': {},
		'@/hooks/stores/useAppStore': { __esModule: true, default: store },
		'@/hooks/stores/useModalStore': { useModalStore: () => () => {} },
		'@/hooks/utils/useTracedQuery': {
			useTracedQuery: () => ({ data: account }),
			useTracedMutation: (options) => {
				mutation = options

				return { mutateAsync: options.mutationFn }
			},
		},
		'@/lib/api/bilibili/api': {},
		'@/utils/error-handling': {},
		'@/utils/neverthrow-utils': {},
		'@/utils/player': {},
		'@/utils/toast': { __esModule: true, default: { success: () => {} } },
	})

	const { useUnifiedTrackActions } = load(
		'features/vv/useUnifiedTrackActions.ts',
	)

	const actions = useUnifiedTrackActions()
	await actions.toggleRemoteFavorite({
		source: 'youtube',
		uniqueKey: 'youtube:1',
		youtubeSong: song,
	})
	assert(mutation)
	assert.equal(states[0].get('account-a:youtube:1'), true)
	assert.equal(
		client.getQueryData([...cloud, 'player-song', 'account-a', song.videoId])
			.likeStatus,
		'LIKE',
	)
	assert.equal(invalidations.length, 3)
	assert(invalidations.every((key) => key.length > cloud.length))
	client.clear()
})

void test('player favorite clears its busy guard without awaiting refetch and rolls back failed likes', async () => {
	const client = new QueryClient({
		defaultOptions: { queries: { gcTime: Infinity } },
	})

	const invalidations = []
	client.invalidateQueries = (filters) => {
		invalidations.push(filters.queryKey)

		return new Promise(() => {})
	}

	const states = []
	const mutations = []
	const actions = []
	const account = { revision: 'account-a' }

	const load = tsModuleLoader({
		react: {
			useRef: (initial) => ({ current: initial }),
			useState: (initial) => {
				const slot = states.length
				states.push(initial)

				return [
					initial,
					(value) => {
						states[slot] = value(states[slot])
					},
				]
			},
		},
		'react-native': { Platform: { OS: 'android' } },
		'@/features/vv/playerTargets': {
			extractYouTubeChannelId: () => null,
			playerTrackToYouTubeSong: () => song,
		},
		'@/features/youtube/api': {
			youtubeCloudKey: cloud,
			getYouTubeAccount: async () => account,
			likeYouTubeSong: async () => {},
		},
		'@/features/youtube/YouTubeAccountDialog': {
			useYouTubeAccount: () => ({ data: account }),
		},
		'@/hooks/stores/useModalStore': { useModalStore: () => () => {} },
		'@/hooks/utils/useTracedQuery': {
			useTracedQuery: () => ({
				data: { likeStatus: 'INDIFFERENT' },
				isPending: false,
			}),
			useTracedMutation: (options) => {
				mutations.push(options)

				return { isPending: false, mutate: (action) => actions.push(action) }
			},
		},
		'@/lib/config/queryClient': { queryClient: client },
		'@/utils/error-handling': { toastAndLogError: () => {} },
		'@/utils/toast': { __esModule: true, default: { success: () => {} } },
	})

	const { useYouTubePlayerActions } = load(
		'features/player/hooks/useYouTubePlayerActions.ts',
	)

	const player = useYouTubePlayerActions({ source: 'youtube' })
	player.toggleLike()
	const action = actions[0]
	const like = mutations[0]
	like.onMutate(action)
	assert.equal(states[1].get('account-a:00000000001'), true)
	await like.mutationFn(action)
	assert.equal(like.onSuccess(undefined, action), undefined)
	assert.equal(like.onSettled(), undefined)
	player.toggleLike()
	assert.equal(actions.length, 2)
	assert.equal(invalidations.length, 3)
	like.onError(new Error('offline'), action)
	assert.equal(states[1].get('account-a:00000000001'), false)
	client.clear()
})
