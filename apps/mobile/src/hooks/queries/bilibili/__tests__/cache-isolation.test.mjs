import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

import ts from 'typescript'

const require = createRequire(
	new URL('../../../../../package.json', import.meta.url),
)

const { QueryClient } = require('@tanstack/react-query')

function setup(
	cookie = { DedeUserID: 'account-a', SESSDATA: 'private' },
	replacementCookie,
) {
	const client = new QueryClient()
	const events = []
	let stateIndex = 0

	const state = {
		bilibiliCookie: cookie,
		hasBilibiliCookie: () => !!state.bilibiliCookie,
		setBilibiliCookie: (value) => {
			events.push('replace-cookie')
			state.bilibiliCookie = { DedeUserID: value }

			return { isErr: () => false }
		},
	}

	const store = Object.assign((selector) => selector(state), {
		getState: () => state,
	})

	const modules = new Map()

	const mocks = {
		'@tanstack/react-query': { useQueryClient: () => client },
		'expo-image': {},
		'@/constants/audioQuality': {},
		'@/hooks/stores/useAppStore': {
			__esModule: true,
			default: store,
			serializeCookieObject: (value) => value.DedeUserID,
			parseCookieToObject: () => ({ isErr: () => false }),
		},
		react: {
			useCallback: (value) => value,
			useMemo: (value) => value(),
			useState: (value) => [
				stateIndex++ === 0 ? replacementCookie : value,
				() => {},
			],
		},
		'react/jsx-runtime': {
			jsx: (type, props) => ({ type, props }),
			jsxs: (type, props) => ({ type, props }),
		},
		'react-native': { StyleSheet: { create: (value) => value } },
		'react-native-paper': {
			Dialog: {},
			Divider: 'Divider',
			Text: 'Text',
			TextInput: 'TextInput',
		},
		'@/components/common/Button': {},
		'@/hooks/queries/bilibili/favorite': {
			favoriteListQueryKeys: { all: ['bilibili', 'favorite'] },
		},
		'@/hooks/stores/useModalStore': {
			useModalStore: (selector) => selector({ close: () => {} }),
		},
		'@/hooks/utils/useTracedQuery': {
			useTracedQuery: (options) => options,
			useTracedInfiniteQuery: (options) => options,
			useTracedMutation: (options) => options,
		},
		'@/lib/api/bilibili/api': {},
		'@/lib/config/queryClient': { queryClient: client },
		'@/utils/error-handling': { toastAndLogError: () => {} },
		'@/utils/neverthrow-utils': {},
		'@/utils/toast': { __esModule: true, default: { success: () => {} } },
	}

	function load(name) {
		if (name in mocks) return mocks[name]

		if (modules.has(name)) return modules.get(name)
		const extension = name.endsWith('CookieLoginModal') ? 'tsx' : 'ts'

		const file = fileURLToPath(
			new URL(`../../../../${name.slice(2)}.${extension}`, import.meta.url),
		)

		const module = { exports: {} }

		const code = ts.transpileModule(readFileSync(file, 'utf8'), {
			compilerOptions: {
				module: ts.ModuleKind.CommonJS,
				target: ts.ScriptTarget.ES2022,
				jsx: ts.JsxEmit.ReactJSX,
			},
		}).outputText

		modules.set(name, module.exports)
		vm.runInNewContext(code, { module, exports: module.exports, require: load })

		return module.exports
	}

	return { client, state, load, events }
}

void test('dynamic feeds, followings and update counters are isolated by account', () => {
	const { client, state, load } = setup()
	const dynamic = load('@/hooks/queries/bilibili/dynamic')

	const accountA = [
		dynamic.useBilibiliDynamicFeed(),
		dynamic.useBilibiliFollowings(42),
		dynamic.useBilibiliDynamicFeedUpdate(),
	]

	client.setQueryData(accountA[2].queryKey, { update_num: 7 })
	state.bilibiliCookie = { DedeUserID: 'account-b' }

	const accountB = [
		dynamic.useBilibiliDynamicFeed(),
		dynamic.useBilibiliFollowings(42),
		dynamic.useBilibiliDynamicFeedUpdate(),
	]

	client.setQueryData(accountB[2].queryKey, { update_num: 5 })

	for (let index = 0; index < accountA.length; index++) {
		assert.notDeepEqual(accountA[index].queryKey, accountB[index].queryKey)
		assert(!JSON.stringify(accountA[index].queryKey).includes('private'))
	}

	dynamic.dismissBilibiliDynamicFeedUpdate()
	assert.equal(client.getQueryData(accountA[2].queryKey).update_num, 7)
	assert.equal(client.getQueryData(accountB[2].queryKey).update_num, 0)
})

void test('cookies without a user id receive stable distinct in-memory account scopes', () => {
	const { load } = setup()

	const { getBilibiliRelationAccount } = load(
		'@/hooks/queries/bilibili/relations',
	)

	const first = { SESSDATA: 'first-private' }
	const second = { SESSDATA: 'second-private' }
	assert.equal(getBilibiliRelationAccount(null), null)
	assert.equal(
		getBilibiliRelationAccount(first),
		getBilibiliRelationAccount(first),
	)
	assert.notEqual(
		getBilibiliRelationAccount(first),
		getBilibiliRelationAccount(second),
	)
	assert(!getBilibiliRelationAccount(first).includes('private'))
})

void test('cookie replacement cancels old requests and removes old dynamic data before publishing identity', async () => {
	for (const replacement of ['account-a', 'account-b']) {
		const { client, state, load, events } = setup(
			{ DedeUserID: 'account-a' },
			replacement,
		)

		const { dynamicFeedQueryKeys } = load('@/hooks/queries/bilibili/dynamic')
		const oldKey = dynamicFeedQueryKeys.feed('account-a')
		const unrelatedKey = dynamicFeedQueryKeys.feed('unrelated-account')
		client.setQueryData(oldKey, 'private feed')
		client.setQueryData(unrelatedKey, 'other feed')
		const cancel = client.cancelQueries.bind(client)
		const remove = client.removeQueries.bind(client)
		client.cancelQueries = async (...args) => {
			events.push('cancel')

			return cancel(...args)
		}

		client.removeQueries = (...args) => {
			events.push('remove')

			return remove(...args)
		}

		const modal = load('@/components/modals/login/CookieLoginModal').default()
		const buttons = modal.props.children.at(-1).props.children
		await buttons
			.find((button) => button.props.testID === 'cookie-login-confirm')
			.props.onPress()

		if (replacement === 'account-a') {
			// An unchanged cookie is an intentional no-op.
			assert.equal(events.length, 0)
		} else {
			assert.deepEqual(events, ['cancel', 'remove', 'replace-cookie'])
			assert.equal(state.bilibiliCookie.DedeUserID, replacement)
			assert.equal(client.getQueryData(oldKey), undefined)
			assert.equal(client.getQueryData(unrelatedKey), 'other feed')
		}
	}
})

void test('player and uploader relation hooks share keys and legacy optimistic updates', async () => {
	const { client, load } = setup()
	const legacy = load('@/hooks/queries/bilibili/user')
	const shared = load('@/hooks/queries/bilibili/relations')
	assert.deepEqual(
		legacy.useUserRelation(42).queryKey,
		shared.useUserRelation(42).queryKey,
	)
	assert.deepEqual(
		legacy.userQueryKeys.relation(42),
		shared.useUserRelation(42).queryKey,
	)

	const mutation = load(
		'@/hooks/mutations/bilibili/user',
	).useModifyUserRelation()

	const variables = { mid: 42, follow: true }
	const result = await mutation.onMutate(variables, { client })
	assert.equal(
		client.getQueryData(shared.useUserRelation(42).queryKey).attribute,
		2,
	)
	await mutation.onError(new Error('offline'), variables, result, { client })
	assert.equal(
		client.getQueryData(shared.useUserRelation(42).queryKey),
		undefined,
	)
})

void test('both following mutations invalidate only their captured account relationship and dynamic caches', async () => {
	for (const legacy of [false, true]) {
		const { client, state, load } = setup()
		const { relationQueryKeys } = load('@/hooks/queries/bilibili/relations')
		const { dynamicFeedQueryKeys } = load('@/hooks/queries/bilibili/dynamic')

		const keys = (account) => [
			relationQueryKeys.relation(account, 42),
			relationQueryKeys.groups(account),
			dynamicFeedQueryKeys.feed(account),
		]

		for (const account of ['account-a', 'account-b']) {
			for (const key of keys(account))
				client.setQueryData(key, { mid: 42, attribute: 0 })
		}

		const mutation = legacy
			? load('@/hooks/mutations/bilibili/user').useModifyUserRelation()
			: load('@/hooks/mutations/bilibili/relations').useSetUserFollowing(42)

		const variables = legacy ? { mid: 42, follow: true } : true
		const result = await mutation.onMutate(variables, { client })
		state.bilibiliCookie = { DedeUserID: 'account-b' }

		if (legacy)
			await mutation.onSettled(true, null, variables, result, { client })
		else await mutation.onSuccess(true, variables, result, { client })

		for (const key of keys('account-a'))
			assert.equal(client.getQueryState(key).isInvalidated, true)

		for (const key of keys('account-b'))
			assert.equal(client.getQueryState(key).isInvalidated, false)
		assert.equal(
			client.getQueryData(relationQueryKeys.relation('account-a', 42))
				.attribute,
			2,
		)
		assert.equal(
			client.getQueryData(relationQueryKeys.relation('account-b', 42))
				.attribute,
			0,
		)
	}
})
