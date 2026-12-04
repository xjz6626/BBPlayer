import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import vm from 'node:vm'

import ts from 'typescript'

import { tsModuleLoader } from '../../../test/loadTsModule.mjs'

const require = createRequire(
	new URL('../../../../package.json', import.meta.url),
)

const source = new URL('../../../', import.meta.url)
const jsx = (type, props) => ({ type, props })

const flatten = (style) =>
	Object.assign({}, ...[style].flat(Infinity).filter(Boolean))

// Exercise component props and callbacks without loading React Native's platform binaries.
function harness(overrides = {}, theme = {}) {
	overrides = {
		'@/features/vv/components/SingerTagBadges': {
			SingerTagBadges: 'SingerTagBadges',
		},
		'@/utils/imageUrl': tsModuleLoader()('utils/imageUrl.ts'),
		'@/features/vv/youtubeTagEnrichment': {
			useEnrichYouTubeTrackTags: (tracks) => tracks,
		},
		...overrides,
	}

	const colors = {
		primary: '#94c9ff',
		onPrimary: '#003258',
		primaryContainer: '#004a77',
		onPrimaryContainer: '#cde5ff',
		surface: '#111820',
		outlineVariant: '#414750',
		onSurface: '#e1e2e8',
		onSurfaceVariant: '#c1c7ce',
		surfaceVariant: '#414750',
		...theme,
	}

	const fonts = {
		titleSmall: { lineHeight: 20 },
		labelSmall: { lineHeight: 16 },
	}

	const state = []
	let index = 0

	const react = {
		memo: (component) => component,
		useState: (initial) => {
			const slot = index++

			if (!(slot in state)) state[slot] = initial

			return [
				state[slot],
				(value) => {
					state[slot] = value
				},
			]
		},
		useRef: (initial) => ({ current: initial }),
		...overrides.react,
		useMemo: (fn) => fn(),
		useCallback: (fn) => fn,
		useEffect: () => {},
	}

	const native = {
		View: 'View',
		ScrollView: 'ScrollView',
		FlatList: 'FlatList',
		StyleSheet: { create: (styles) => styles, flatten },
		useWindowDimensions: () => ({ fontScale: 1.5 }),
		...overrides['react-native'],
	}

	const paper = {
		Dialog: {
			Title: 'Dialog.Title',
			Content: 'Dialog.Content',
			ScrollArea: 'Dialog.ScrollArea',
			Actions: 'Dialog.Actions',
		},
		Portal: 'Portal',
		TextInput: 'TextInput',
		Chip: 'Chip',
		Text: 'Text',
		Button: 'Button',
		Surface: 'Surface',
		SegmentedButtons: 'SegmentedButtons',
		IconButton: 'IconButton',
		TouchableRipple: 'TouchableRipple',
		Avatar: { Icon: 'Avatar.Icon', Text: 'Avatar.Text' },
		Card: Object.assign(() => {}, { Content: 'Card.Content' }),
		Appbar: {
			Header: 'Appbar.Header',
			BackAction: 'Appbar.BackAction',
			Content: 'Appbar.Content',
		},
		useTheme: () => ({ colors, fonts }),
	}

	return {
		colors,
		load(path) {
			const module = { exports: {} }

			const code = ts.transpileModule(
				readFileSync(new URL(path, source), 'utf8'),
				{
					compilerOptions: {
						module: ts.ModuleKind.CommonJS,
						target: ts.ScriptTarget.ES2022,
						jsx: ts.JsxEmit.ReactJSX,
					},
				},
			).outputText

			vm.runInNewContext(code, {
				module,
				exports: module.exports,
				require: (name) => {
					if (name === 'react') return react

					if (name === 'react/jsx-runtime')
						return { jsx, jsxs: jsx, Fragment: 'Fragment' }

					if (name === 'react-native') return native

					if (name === 'react-native-paper') return paper

					if (name in overrides)
						return overrides[name]?.default
							? { __esModule: true, ...overrides[name] }
							: overrides[name]
					throw new Error(`Missing component test dependency: ${name}`)
				},
			})

			return module.exports
		},
		render(component, props = {}) {
			index = 0

			return component(props)
		},
	}
}

function nodes(root) {
	if (Array.isArray(root)) return root.flatMap(nodes)

	if (!root?.props) return []

	return [root, ...nodes(root.props?.children)]
}

const find = (root, predicate) => nodes(root).find(predicate)
const component = (name) => ({ [name]: name })

test('filter chips retain selection, readable paired colors and presses across theme roles', () => {
	for (const theme of [
		{},
		{
			primaryContainer: '#d3e4ff',
			onPrimaryContainer: '#001c38',
			surface: '#fdfcff',
			onSurfaceVariant: '#42474e',
		},
		{
			primary: '#000000',
			primaryContainer: '#143747',
			onPrimaryContainer: '#ffffff',
			surface: '#ffffff',
			onSurfaceVariant: '#333333',
		},
	]) {
		const h = harness({}, theme)
		const { VVFilterChip } = h.load('features/vv/components/VVFilterChip.tsx')
		let pressed = false

		for (const selected of [false, true]) {
			const chip = h.render(VVFilterChip, {
				selected,
				icon: ({ color, size }) => jsx('FilterIcon', { color, size }),
				children: '日V',
				onPress: () => {
					pressed = true
				},
			})

			assert.equal(chip.props.selected, selected)
			assert.equal(chip.props.mode, selected ? 'flat' : 'outlined')
			assert.equal(
				flatten(chip.props.style).backgroundColor,
				selected ? h.colors.primaryContainer : h.colors.surface,
			)
			assert.equal(
				flatten(chip.props.textStyle).color,
				selected ? h.colors.onPrimaryContainer : h.colors.onSurfaceVariant,
			)
			assert.equal(chip.props.showSelectedCheck, true)
			assert.equal(
				chip.props.icon({ color: chip.props.theme.colors.primary, size: 18 })
					.props.color,
				flatten(chip.props.textStyle).color,
			)
			assert.equal(chip.props.theme.colors.surface, h.colors.surface)
			assert.equal(chip.props.theme.fonts.titleSmall.lineHeight, 20)
			assert.equal(h.colors.primary, theme.primary ?? '#94c9ff')
			chip.props.onPress()
		}

		assert.equal(pressed, true)
	}
})

test('following selector keeps selected labels readable and toggles the chosen creator', () => {
	const h = harness({
		'@/components/common/ActivityIndicator': { default: 'ActivityIndicator' },
	})

	const { UnifiedFollowingSelector } = h.load(
		'features/vv/components/UnifiedFollowingSelector.tsx',
	)

	const creator = {
		key: 'youtube::UCmiku',
		source: 'youtube',
		name: '初音未来',
	}

	let selected = 'unchanged'

	const props = {
		creators: [creator],
		onSelect: (value) => {
			selected = value
		},
		onEndReached: () => {},
	}

	for (const selectedKey of [undefined, creator.key]) {
		const root = h.render(UnifiedFollowingSelector, { ...props, selectedKey })
		const list = find(root, (node) => node.type === 'FlatList')
		const all = list.props.ListHeaderComponent
		const avatar = find(all, (node) => node.type === 'Avatar.Icon')
		const label = find(all, (node) => node.type === 'Text')
		assert.equal(
			flatten(label.props.style).color,
			selectedKey ? h.colors.onSurface : h.colors.onPrimaryContainer,
		)
		assert.equal(
			avatar.props.color,
			selectedKey ? h.colors.onSurfaceVariant : h.colors.onPrimary,
		)
		const person = list.props.renderItem({ item: creator })
		const name = find(person, (node) => node.props?.children === '初音未来')
		assert.equal(
			flatten(name.props.style).color,
			selectedKey ? h.colors.onPrimaryContainer : h.colors.onSurface,
		)
		person.props.onPress()
		assert.equal(selected, selectedKey ? undefined : creator)
	}
})

test('collection subtitles keep one localized type and never leave an empty separator', () => {
	const h = harness()

	const { formatYouTubeCollectionSubtitle: format } = h.load(
		'features/youtube/collectionMetadata.ts',
	)

	for (const subtitle of [
		'音乐人 · 每月听众 12万',
		'歌手 • Miku',
		'ARTIST · Miku',
		'播放列表 · 往生',
		'Playlist • Miku',
		'专辑 · 2026',
		'Album • Miku',
		'单曲 · 2026',
		'Single • Miku',
		'EP · 2026',
	]) {
		assert.equal(format({ kind: 'artist', subtitle }), subtitle)
	}

	assert.equal(
		format({ kind: 'album', subtitle: '  Miku · 2026 ' }),
		'专辑 · Miku · 2026',
	)
	assert.equal(format({ kind: 'playlist', subtitle: ' ' }), '歌单')
	assert.equal(
		format({ kind: 'artist', subtitle: 'Artistically' }),
		'歌手 · Artistically',
	)
})

test('track cards reserve the same title and badge space for short and long titles at large font scale', () => {
	const h = harness({
		'@/components/common/CoverWithPlaceHolder': { default: 'Cover' },
		'@/features/playlist/remote/components/TrackMenuButton':
			component('TrackMenuButton'),
		'@/features/vv/components/SourceBadge': component('SourceBadge'),
		'@/hooks/player/useIsCurrentTrack': { useIsCurrentTrack: () => false },
	})

	const { UnifiedTrackCard } = h.load(
		'features/vv/components/UnifiedTrackCard.tsx',
	)

	for (const [title, badges] of [
		['短歌名', []],
		['占据完整两行的很长很长的歌曲标题', ['日V', 'MV']],
	]) {
		let played

		const item = {
			title,
			badges,
			artistName: 'Miku',
			source: 'youtube',
			uniqueKey: title,
		}

		const card = h.render(UnifiedTrackCard, {
			item,
			onPress: (value) => {
				played = value
			},
		})

		const titleNode = find(card, (node) => node.props?.variant === 'titleSmall')

		const badgesNode = find(
			card,
			(node) => node.props?.variant === 'labelSmall',
		)

		assert.equal(flatten(titleNode.props.style).minHeight, 60)
		assert.equal(flatten(badgesNode.props.style).minHeight, 24)
		assert.equal(
			find(card, (node) => node.type === 'SingerTagBadges').props.eager,
			'visible',
		)
		find(card, (node) => node.type === 'TouchableRipple').props.onPress()
		assert.equal(played, item)
	}
})

test('YouTube dynamic cards use bounded media layouts and retain all four actions', () => {
	const actions = {
		isRemoteFavorite: () => false,
		buildMenuItems: () => [],
		isPending: false,
	}

	const mutations = []
	const routes = []

	const h = harness({
		'@tanstack/react-query': { useQueryClient: () => ({}) },
		'expo-image': component('Image'),
		'expo-router': {
			useRouter: () => ({ push: (route) => routes.push(route) }),
		},
		'@/features/dynamic/DynamicFeedItem': { default: 'DynamicFeedItem' },
		'@/features/playlist/remote/components/TrackMenuButton':
			component('TrackMenuButton'),
		'@/features/vv/components/SourceBadge': component('SourceBadge'),
		'@/features/vv/types': { toUnifiedYouTubeTrack: (song) => song },
		'@/features/youtube/api': {},
		'@/hooks/utils/useTracedQuery': {
			useTracedMutation: () => ({
				mutate: (action) => mutations.push(action),
				isPending: false,
			}),
		},
		'@/utils/error-handling': {},
		'@/utils/time': { formatDurationToHHMMSS: () => '3:28' },
	})

	const { UnifiedDynamicCard } = h.load(
		'features/vv/components/UnifiedDynamicCard.tsx',
	)

	for (const mediaKind of ['song', 'album', 'mv']) {
		const entry = {
			id: mediaKind,
			source: 'youtube',
			mediaKind,
			authorId: 'UCmiku',
			authorName: 'Miku',
			badges: [],
			textContent: 'Miku · 2026',
			viewCountText: '12万次播放',
			...(mediaKind === 'album'
				? {
						collection: { kind: 'album', title: '新发行', browseId: 'MPRE123' },
					}
				: { track: { title: '新发行', duration: 208 } }),
		}

		const wrapper = h.render(UnifiedDynamicCard, { entry, actions })
		const card = h.render(wrapper.type, wrapper.props)

		const badgeWrapper = find(
			card,
			(node) => node.type?.name === 'DynamicBadges',
		)

		const badges = h.render(badgeWrapper.type, badgeWrapper.props)
		const singers = find(badges, (node) => node.type === 'SingerTagBadges')

		if (entry.track) {
			assert.equal(singers.props.eager, 'visible')
			assert.equal(singers.props.title, entry.track.title)
			assert.equal(singers.props.artistName, entry.authorName)
		} else assert.equal(singers, undefined)

		const cover = find(
			card,
			(node) =>
				node.props?.accessibilityLabel ===
				`${mediaKind === 'album' ? '查看' : '播放'} 新发行`,
		)

		const style = flatten(cover.props.style)

		if (mediaKind === 'mv') {
			assert.equal(style.aspectRatio, 16 / 9)
			assert.equal(style.maxHeight, 196)
		} else {
			assert.equal(style.width, 108)
			assert.equal(style.height, 108)
		}

		const buttons = nodes(card).filter((node) => node.type === 'Button')
		assert.equal(buttons.length, 4)
		assert.equal(
			buttons.filter((button) => button.props.mode === 'contained').length,
			1,
		)
		assert.equal(buttons.at(-1).props.icon, 'play')
		buttons[0].props.onPress()
		buttons[1].props.onPress()
		buttons[2].props.onPress()
		buttons[3].props.onPress()
		assert.equal(
			find(card, (node) => node.props?.variant === 'titleMedium').props
				.numberOfLines,
			2,
		)
	}

	assert.deepEqual(mutations, [
		'favorite',
		'radio',
		'play',
		'favorite',
		'radio',
		'play',
		'favorite',
		'radio',
		'play',
	])
	assert.equal(routes.length, 3)
})

for (const path of ['app/recommendations.tsx', 'app/discover/[tag].tsx'])
	test(`${path} ignores background refetch and resets manual refresh`, async () => {
		let complete

		const feed = {
			tracks: [],
			youtubeShelves: [],
			isRefetching: true,
			refetch: () =>
				new Promise((resolve) => {
					complete = resolve
				}),
		}

		const h = harness({
			'expo-router': {
				useRouter: () => ({}),
				useLocalSearchParams: () => ({ tag: 'miku' }),
			},
			'@/features/vv/catalog': {
				getVVDiscoverTag: () => ({
					id: 'miku',
					name: '初音未来',
					scene: 'jp_vocaloid',
				}),
			},
			'@/features/vv/discover': { useVVTagDiscover: () => feed },
			'@/features/vv/components/VVFilterChip': component('VVFilterChip'),
			'@/features/vv/components/YouTubeDiscoverShelves': component(
				'YouTubeDiscoverShelves',
			),
			'@/features/vv/components/SceneFilterBar': component('SceneFilterBar'),
			'@/features/vv/components/UnifiedFeedList': component('UnifiedFeedList'),
			'@/features/vv/recommendations': {
				useVVRecommendationsInfinite: () => feed,
			},
			'@/features/vv/useVVPlayback': { useVVPlayback: () => ({}) },
			'@/hooks/stores/useAppStore': { default: () => 'all' },
			'@/hooks/ui/useNowPlayingBar': { useNowPlayingBar: () => {} },
			'@/hooks/ui/useResponsiveLayout': { MAX_WIDTH: { content: 840 } },
		})

		const { default: Page } = h.load(path)

		const list = () =>
			find(h.render(Page), (node) => node.type === 'UnifiedFeedList')

		assert.equal(list().props.refreshing, false)
		list().props.refetch()
		assert.equal(list().props.refreshing, true)
		complete({ isError: true })
		await new Promise(setImmediate)
		assert.equal(list().props.refreshing, false)
	})

test('heatmap dates cover full Monday weeks, including a Sunday one year ago', () => {
	const h = harness({ dayjs: require('dayjs') })

	const { getPlayHistoryHeatmapRange, PLAY_HISTORY_HEATMAP_WEEK_STARTS_ON } =
		h.load('utils/playHistoryDateRange.ts')

	const dayjs = require('dayjs')
	assert.equal(PLAY_HISTORY_HEATMAP_WEEK_STARTS_ON, 1)

	for (const date of ['2026-12-02', '2026-12-07', '2026-01-01']) {
		const now = dayjs(date).toDate()
		const range = getPlayHistoryHeatmapRange(now)
		assert.equal(dayjs(range.startDate).day(), 1)
		assert(
			dayjs(range.startDate).valueOf() <=
				dayjs(now).subtract(1, 'year').startOf('day').valueOf(),
		)
		assert.equal(dayjs(range.endDate).format('YYYY-MM-DD'), date)
		assert.equal(dayjs(range.endTimeMs).diff(dayjs(range.endDate), 'day'), 1)
	}
})

test('search history takes its natural height and preserves tap and long press behavior', () => {
	const events = []

	const h = harness({
		'react-native': { Keyboard: { dismiss: () => events.push('dismiss') } },
	})

	const { default: History } = h.load('features/search/SearchHistory.tsx')

	const root = h.render(History, {
		searchHistory: [{ id: 'one', text: 'Miku' }],
		onHistoryPress: (query) => events.push(query),
		onRemoveHistoryItem: (id) => events.push(id),
		onClearHistory: () => {},
		onDismiss: () => {},
		panelVisible: false,
	})

	assert.equal(root.type, 'View')
	assert.equal(flatten(root.props.style).flex, undefined)
	const chip = find(root, (node) => node.type === 'Chip')
	chip.props.onPress()
	chip.props.onLongPress()
	assert.deepEqual(events, ['dismiss', 'Miku', 'one'])
	assert.equal(
		h.render(History, { panelVisible: true }).props.pointerEvents,
		'none',
	)
})

test('heatmap displays Chinese Monday labels and rounds viewport to whole weeks on resize', () => {
	const dayjs = require('dayjs')
	const scrolls = []
	const locale = require('dayjs/locale/zh-cn')
	dayjs.locale(locale, null, true)

	const h = harness({
		react: {
			useRef: (initial) => ({
				current:
					initial === null
						? { scrollTo: (options) => scrolls.push(options) }
						: initial,
			}),
		},
		dayjs,
		'react-native-svg': { default: 'Svg', G: 'G', Text: 'SvgText' },
		'../constants/theme': { DEFAULT_LIGHT_THEME: {}, DEFAULT_DARK_THEME: {} },
		'../utils/calendar': {
			countData: (data) => data,
			getWeeklyData: () =>
				Array.from({ length: 53 }, (_, week) => ({
					weekStart: dayjs('2025-12-01').add(week, 'week').toDate(),
				})),
		},
		'./WeeklyHeatMapGrid': { default: 'WeeklyHeatMapGrid' },
	})

	const { WeeklyHeatMap } = h.load(
		'../../../packages/heatmap/src/components/WeeklyHeatMap.tsx',
	)

	const props = {
		data: {},
		cellSize: 16,
		cellGap: 4,
		locale: 'zh-cn',
		weekStartsOn: 1,
		headerTextFormat: 'M月',
		initialScrollEnd: true,
	}

	let tree = h.render(WeeklyHeatMap, props)

	const labels = nodes(tree)
		.filter((node) => node.type === 'SvgText')
		.map((node) => node.props.children)

	assert.deepEqual(labels.slice(0, 7), [
		'周一',
		'周二',
		'周三',
		'周四',
		'周五',
		'周六',
		'周日',
	])

	for (const width of [381, 700, 360]) {
		tree.props.onLayout({ nativeEvent: { layout: { width } } })
		tree = h.render(WeeklyHeatMap, props)

		const viewport = flatten(
			find(tree, (node) => node.type === 'ScrollView').props.style,
		).maxWidth

		assert(viewport <= width - 36)
		assert(viewport > width - 36 - 20)
		assert.equal(viewport % 20, 0)
		find(tree, (node) => node.type === 'ScrollView').props.onLayout({
			nativeEvent: { layout: { width: viewport + 0.00001 } },
		})
		assert.equal(scrolls.at(-1).x, 1060 - viewport)
		assert.equal(scrolls.at(-1).x % 20, 0)
	}
})

test('user search headers never insert an orphan track heading, with empty and populated results', () => {
	for (const count of [0, 1, 2]) {
		const h = harness({
			color: require('color'),
			'expo-image': component('Image'),
			'expo-router': { useRouter: () => ({}) },
			he: { decode: (text) => text },
			'react-native-gesture-handler': component('Touchable'),
			'@/components/common/ActivityIndicator': { default: 'ActivityIndicator' },
			'@/hooks/queries/bilibili/search': {
				useUserSearchResults: () => ({
					data: {
						result: Array.from({ length: count }, (_, mid) => ({
							mid,
							upic: 'https://avatar',
							uname: '作者',
							fans: 1,
							videos: 1,
						})),
					},
				}),
			},
			'@/hooks/stores/useAppStore': { default: () => true },
		})

		const { SearchUserHeader } = h.load(
			'features/playlist/remote/search-result/components/SearchUserHeader.tsx',
		)

		const tree = h.render(SearchUserHeader, { query: '初音未来' })
		assert.equal(
			find(tree, (node) => node.props.children === '相关视频'),
			undefined,
		)

		if (count > 0)
			assert(find(tree, (node) => node.props.children === '相关 UP 主'))
	}
})

test('global search places the single track heading after YouTube collections and updates its source label', () => {
	const emptyFeed = { data: { pages: [] } }

	const h = harness({
		'@legendapp/list/react-native': component('LegendList'),
		'react-native': { Platform: { OS: 'android' } },
		'expo-router': {
			useLocalSearchParams: () => ({ query: '初音未来' }),
			useRouter: () => ({}),
		},
		he: {},
		'react-native-safe-area-context': {
			useSafeAreaInsets: () => ({ bottom: 0 }),
		},
		'@/components/common/ActivityIndicator': { default: 'ActivityIndicator' },
		'@/components/theme/ThemedRefreshControl': { default: 'RefreshControl' },
		'@/features/playlist/remote/search-result/components/SearchUserHeader':
			component('SearchUserHeader'),
		'@/features/vv/components/UnifiedTrackRow': component('UnifiedTrackRow'),
		'@/features/vv/playlistPayloads': {},
		'@/features/vv/types': {},
		'@/features/vv/useUnifiedTrackActions': {
			useUnifiedTrackActions: () => ({}),
		},
		'@/features/youtube/parsers': {},
		'@/features/youtube/search': { useYouTubeMusicSearch: () => emptyFeed },
		'@/features/youtube/YouTubeCollectionShelf': component(
			'YouTubeCollectionShelf',
		),
		'@/hooks/queries/bilibili/search': { useSearchResults: () => emptyFeed },
		'@/hooks/router/usePreventRemove': { default: () => {} },
		'@/hooks/stores/useModalStore': { useModalStore: () => () => {} },
		'@/hooks/ui/useDoubleTapScrollToTop': {
			useDoubleTapScrollToTop: () => ({}),
		},
		'@/hooks/ui/useNowPlayingBar': { useNowPlayingBar: () => {} },
		'@/hooks/ui/useResponsiveLayout': { MAX_WIDTH: { content: 840 } },
		'@/utils/time': {},
	})

	const { default: Page } = h.load(
		'app/playlist/remote/search-result/global/[query].tsx',
	)

	const wrapper = h.render(Page)
	const tree = h.render(wrapper.type, wrapper.props)
	const list = find(tree, (node) => node.type === 'LegendList')
	const header = nodes(list.props.ListHeaderComponent)

	const collectionIndex = header.findIndex(
		(node) => node.type === 'YouTubeCollectionShelf',
	)

	const headingIndex = header.findIndex(
		(node) => node.props.children === '相关歌曲 / 视频',
	)

	assert(collectionIndex > 0)
	assert(headingIndex > collectionIndex)
	find(tree, (node) => node.type === 'SegmentedButtons').props.onValueChange(
		'bilibili',
	)

	const bili = find(
		h.render(wrapper.type, wrapper.props),
		(node) => node.type === 'LegendList',
	)

	assert(
		find(
			bili.props.ListHeaderComponent,
			(node) => node.props.children === '相关视频',
		),
	)
	assert.equal(
		find(
			bili.props.ListHeaderComponent,
			(node) => node.type === 'YouTubeCollectionShelf',
		),
		undefined,
	)
})

test('source badge allows the player to center it within the artist and follow row', () => {
	const h = harness()
	const { SourceBadge } = h.load('features/vv/components/SourceBadge.tsx')

	const badge = h.render(SourceBadge, {
		source: 'youtube',
		style: { alignSelf: 'center' },
	})

	assert.equal(flatten(badge.props.style).alignSelf, 'center')
	assert.equal(
		find(badge, (node) => node.type === 'Text').props.children,
		'YTM',
	)
})

test('dynamic tabs default to the connected platform, preserve manual choice and clear author selection', () => {
	for (const os of ['android', 'ios']) {
		let bilibili = false
		let youtube = true
		const calls = []

		const h = harness({
			'@legendapp/list/react-native': component('LegendList'),
			'expo-router': { useRouter: () => ({}), useFocusEffect: () => {} },
			'react-native': { Platform: { OS: os } },
			'react-native-safe-area-context': {
				useSafeAreaInsets: () => ({ top: 0 }),
			},
			'@/components/common/ActivityIndicator': { default: 'ActivityIndicator' },
			'@/components/common/IconButton': { default: 'IconButton' },
			'@/components/NativeTabPage': { default: 'NativeTabPage' },
			'@/components/navigation/SkinAppbarBackground': {
				default: 'SkinAppbarBackground',
			},
			'@/components/theme/ThemedRefreshControl': {
				default: 'RefreshControl',
				ThemedRefreshIndicator: 'RefreshIndicator',
			},
			'@/features/vv/components/UnifiedDynamicCard':
				component('UnifiedDynamicCard'),
			'@/features/vv/components/UnifiedFollowingSelector': component(
				'UnifiedFollowingSelector',
			),
			'@/features/vv/components/VVFilterChip': component('VVFilterChip'),
			'@/features/vv/dynamicFeedLogic': tsModuleLoader()(
				'features/vv/dynamicFeedLogic.ts',
			),
			'@/features/vv/dynamicFeed': {
				useVVUnifiedDynamicFeed: (selectedSource, creator) => {
					calls.push({ source: selectedSource, creator })

					return { requiresLogin: false, creators: [], items: [], errors: [] }
				},
			},
			'@/features/vv/useUnifiedTrackActions': {
				useUnifiedTrackActions: () => ({}),
			},
			'@/features/youtube/YouTubeAccountDialog': {
				useYouTubeAccount: () => ({ data: youtube ? {} : null }),
				YouTubeAccountDialog: 'YouTubeAccountDialog',
			},
			'@/hooks/queries/bilibili/dynamic': {},
			'@/hooks/stores/useAppStore': {
				default: (selector) =>
					selector({
						hasBilibiliCookie: () => bilibili,
						settings: { filterNonMusicDynamics: true },
						setSettings: () => {},
					}),
			},
			'@/hooks/theme/useActiveSkin': { default: () => ({}) },
		})

		const { default: Tab } = h.load('app/(tabs)/dynamic.tsx')
		const page = h.render(Tab).props.children
		const render = () => h.render(page.type, page.props)
		let tree = render()
		assert.equal(calls.at(-1).source, os === 'android' ? 'youtube' : 'bilibili')
		const tabs = find(tree, (node) => node.type === 'SegmentedButtons')

		if (os === 'ios') {
			assert.equal(tabs, undefined)
			continue
		}

		assert.deepEqual(
			Array.from(tabs.props.buttons, (button) => button.value),
			['bilibili', 'youtube'],
		)
		find(
			tree,
			(node) => node.type === 'UnifiedFollowingSelector',
		).props.onSelect({ key: 'youtube::artist', source: 'youtube' })
		tree = render()
		assert(calls.at(-1).creator)
		find(tree, (node) => node.type === 'SegmentedButtons').props.onValueChange(
			'bilibili',
		)
		tree = render()
		assert.equal(calls.at(-1).creator, undefined)
		assert.equal(calls.at(-1).source, 'bilibili')
		bilibili = true
		youtube = false
		render()
		youtube = true
		render()
		assert.equal(calls.at(-1).source, 'bilibili')
	}
})

test('create playlist form validates title and submits privacy and initial song; default remains private', async () => {
	for (const initialSong of [
		undefined,
		{ kind: 'song', videoId: 'MTXs3LIAE24' },
	]) {
		let mutation
		let payload
		let invalidated = false
		let success

		const h = harness({
			'@/features/youtube/api': {
				createYouTubePlaylist: async (options) => {
					payload = options

					return { title: options.title }
				},
				youtubeCloudKey: ['youtube', 'cloud'],
			},
			'@/hooks/utils/useTracedQuery': {
				useTracedMutation: (options) => {
					mutation = options

					return { isPending: false, mutate: () => {} }
				},
			},
			'@/lib/config/queryClient': {
				queryClient: {
					invalidateQueries: async () => {
						invalidated = true
					},
				},
			},
			'@/utils/error-handling': {},
			'@/utils/toast': {
				default: {
					success: (value) => {
						success = value
					},
				},
			},
		})

		const { CreateYouTubePlaylistDialog: Form } = h.load(
			'features/youtube/CreateYouTubePlaylistDialog.tsx',
		)

		const props = { visible: true, onDismiss: () => {}, initialSong }
		let tree = h.render(Form, props)
		assert(
			find(
				tree,
				(node) => node.props?.testID === 'youtube-playlist-create-confirm',
			).props.disabled,
		)
		assert.equal(
			find(tree, (node) => node.type === 'SegmentedButtons').props.value,
			'PRIVATE',
		)
		find(
			tree,
			(node) => node.props?.testID === 'youtube-playlist-title',
		).props.onChangeText('新建歌单')
		tree = h.render(Form, props)
		assert.equal(
			find(
				tree,
				(node) => node.props?.testID === 'youtube-playlist-create-confirm',
			).props.disabled,
			false,
		)
		find(tree, (node) => node.type === 'SegmentedButtons').props.onValueChange(
			'UNLISTED',
		)
		h.render(Form, props)
		await mutation.mutationFn()
		assert.equal(payload.privacyStatus, 'UNLISTED')
		assert.equal(payload.title, '新建歌单')
		assert.deepEqual(
			payload.videoIds ? Array.from(payload.videoIds) : undefined,
			initialSong ? [initialSong.videoId] : undefined,
		)
		mutation.onSuccess({ title: '新建歌单' })
		assert(invalidated)
		assert(success.includes(initialSong ? '加入当前歌曲' : '新建'))
	}
})

test('playlist picker marks included songs, offers creation with the current song, and distinguishes duplicate success', async () => {
	for (const status of ['added', 'duplicate']) {
		let queryOptions
		let mutationOptions
		let loadedVideo
		let invalidations = 0
		let message
		const song = { videoId: 'MTXs3LIAE24', title: '新曲' }

		const target = {
			kind: 'playlist',
			browseId: 'VLPLmine',
			title: '我的歌单',
			containsSelectedVideos: 'ALL',
		}

		const h = harness({
			'@/components/common/ActivityIndicator': { default: 'ActivityIndicator' },
			'@/features/youtube/api': {
				youtubeCloudKey: ['youtube', 'cloud'],
				getEditableYouTubePlaylists: async (id) => {
					loadedVideo = id

					return [target]
				},
				addSongToYouTubePlaylist: async () => ({ status }),
			},
			'@/features/youtube/CreateYouTubePlaylistDialog': component(
				'CreateYouTubePlaylistDialog',
			),
			'@/features/youtube/YouTubeAccountDialog': {
				useYouTubeAccount: () => ({ data: { revision: 'account' } }),
				YouTubeAccountDialog: 'YouTubeAccountDialog',
			},
			'@/hooks/utils/useTracedQuery': {
				useTracedQuery: (config) => {
					queryOptions = config

					return { data: [target] }
				},
				useTracedMutation: (config) => {
					mutationOptions = config

					return { isPending: false }
				},
			},
			'@/lib/config/queryClient': {
				queryClient: {
					invalidateQueries: async () => {
						invalidations++
					},
				},
			},
			'@/utils/error-handling': {},
			'@/utils/toast': {
				default: {
					success: (value) => {
						message = value
					},
				},
			},
		})

		const { AddSongToYouTubePlaylistModal: Picker } = h.load(
			'features/youtube/AddSongToYouTubePlaylistModal.tsx',
		)

		const props = { song, onDismiss: () => {}, hosted: true }
		let tree = h.render(Picker, props)
		await queryOptions.queryFn()
		assert.equal(loadedVideo, song.videoId)
		assert(find(tree, (node) => node.props?.icon === 'check'))
		find(
			tree,
			(node) => node.props?.testID === 'youtube-playlist-create',
		).props.onPress()
		tree = h.render(Picker, props)

		const create = find(
			tree,
			(node) => node.type === 'CreateYouTubePlaylistDialog',
		)

		assert.equal(create.props.visible, true)
		assert.equal(create.props.initialSong, song)
		const result = await mutationOptions.mutationFn(target)
		mutationOptions.onSuccess(result)
		assert.equal(invalidations, 1)
		assert.equal(
			message,
			status === 'duplicate'
				? '该歌曲已在此歌单中'
				: '已添加到 YouTube Music 歌单',
		)
	}
})

test('library playlist header creates empty playlists and shows only manual refresh activity', async () => {
	let complete

	const feed = {
		data: {
			pages: [
				{
					items: [
						{
							kind: 'playlist',
							title: '我的歌单',
							browseId: 'VLPLmine',
							owned: true,
						},
					],
				},
			],
		},
		isRefetching: true,
		refetch: () =>
			new Promise((resolve) => {
				complete = resolve
			}),
	}

	const h = harness({
		'@legendapp/list/react-native': component('LegendList'),
		'react-native': { Platform: { OS: 'android' } },
		'react-native-safe-area-context': {
			useSafeAreaInsets: () => ({ bottom: 0 }),
		},
		'@/components/common/ActivityIndicator': { default: 'ActivityIndicator' },
		'@/components/common/CoverWithPlaceHolder': { default: 'Cover' },
		'@/components/theme/ThemedRefreshControl': { default: 'RefreshControl' },
		'@/features/playlist/remote/components/TrackMenuButton':
			component('TrackMenuButton'),
		'@/features/vv/components/UnifiedTrackRow': component('UnifiedTrackRow'),
		'@/features/vv/components/VVFilterChip': component('VVFilterChip'),
		'@/features/vv/types': {},
		'@/features/vv/useUnifiedTrackActions': {
			useUnifiedTrackActions: () => ({}),
		},
		'@/features/youtube/AddSongToYouTubePlaylistModal': component(
			'AddSongToYouTubePlaylistModal',
		),
		'@/features/youtube/CreateYouTubePlaylistDialog': component(
			'CreateYouTubePlaylistDialog',
		),
		'@/features/youtube/api': { youtubeCloudKey: ['youtube', 'cloud'] },
		'@/features/youtube/parsers': { youtubeItemKey: (item) => item.browseId },
		'@/features/youtube/search': { useYouTubeMusicSearch: () => ({}) },
		'@/features/youtube/YouTubeAccountDialog': {
			useYouTubeAccount: () => ({ data: { revision: 'account' } }),
			YouTubeAccountDialog: 'YouTubeAccountDialog',
		},
		'@/features/youtube/YouTubeCollectionShelf': {},
		'@/hooks/utils/useTracedQuery': {
			useTracedQuery: () => ({}),
			useTracedInfiniteQuery: () => feed,
			useTracedMutation: () => ({}),
		},
		'@/lib/config/queryClient': {},
		'@/utils/error-handling': {},
		'@/utils/toast': {},
	})

	const { YouTubeLibraryView: Library } = h.load(
		'features/youtube/YouTubeLibraryView.tsx',
	)

	const render = () => h.render(Library, {})
	let tree = render()
	assert.equal(
		find(
			tree,
			(node) => node.props?.testID === 'youtube-library-create-playlist',
		),
		undefined,
	)
	find(
		tree,
		(node) => node.type === 'VVFilterChip' && node.props.children === '歌单',
	).props.onPress()
	tree = render()

	const create = find(
		tree,
		(node) => node.props?.testID === 'youtube-library-create-playlist',
	)

	assert(create)
	create.props.onPress()
	tree = render()
	assert.equal(
		find(tree, (node) => node.type === 'CreateYouTubePlaylistDialog').props
			.visible,
		true,
	)
	const list = () => find(render(), (node) => node.type === 'LegendList')
	assert.equal(list().props.refreshControl.props.refreshing, false)
	const refreshing = list().props.refreshControl.props.onRefresh()
	assert.equal(list().props.refreshControl.props.refreshing, true)
	complete({ isError: true })
	await refreshing
	assert.equal(list().props.refreshControl.props.refreshing, false)
})

function enrichedYouTubeScreenHarness(items, shelves = []) {
	const converted = tsModuleLoader()('features/vv/types.ts')

	return harness({
		'@legendapp/list/react-native': component('LegendList'),
		'expo-router': { useRouter: () => ({}), router: {} },
		'react-native': { Platform: { OS: 'android' } },
		'react-native-safe-area-context': {
			useSafeAreaInsets: () => ({ bottom: 0 }),
		},
		'@/components/common/ActivityIndicator': { default: 'ActivityIndicator' },
		'@/components/common/CoverWithPlaceHolder': { default: 'Cover' },
		'@/components/theme/ThemedRefreshControl': { default: 'RefreshControl' },
		'@/features/playlist/remote/components/TrackMenuButton':
			component('TrackMenuButton'),
		'@/features/vv/components/UnifiedTrackRow': component('UnifiedTrackRow'),
		'@/features/vv/components/UnifiedTrackCard': component('UnifiedTrackCard'),
		'@/features/vv/components/VVFilterChip': component('VVFilterChip'),
		'@/features/vv/components/YouTubeDiscoverShelves': {
			mergeYouTubeShelves: (value) => value,
		},
		'@/features/vv/types': converted,
		'@/features/vv/useUnifiedTrackActions': {
			useUnifiedTrackActions: () => ({ buildMenuItems: () => [] }),
		},
		'@/features/vv/youtubeTagEnrichment': {
			useEnrichYouTubeTrackTags: (tracks) =>
				tracks.map((track) => ({
					...track,
					scene: 'jp_vocaloid',
					score: 100,
					badges: ['日V'],
					youtubeSong: {
						...track.youtubeSong,
						sourceTitle: 'Song (feat. GUMI)',
					},
				})),
		},
		'@/features/vv/trackPersistence': {},
		'@/features/youtube/AddSongToYouTubePlaylistModal': component(
			'AddSongToYouTubePlaylistModal',
		),
		'@/features/youtube/CreateYouTubePlaylistDialog': component(
			'CreateYouTubePlaylistDialog',
		),
		'@/features/youtube/api': { youtubeCloudKey: ['youtube', 'cloud'] },
		'@/features/youtube/parsers': { youtubeItemKey: (item) => item.videoId },
		'@/features/youtube/search': { useYouTubeMusicSearch: () => ({}) },
		'@/features/youtube/YouTubeAccountDialog': {
			useYouTubeAccount: () => ({ data: { revision: 'account' } }),
			YouTubeAccountDialog: 'YouTubeAccountDialog',
		},
		'@/features/youtube/YouTubeCollectionShelf': component(
			'YouTubeCollectionShelf',
		),
		'@/features/youtube/collectionMetadata': {
			formatYouTubeCollectionSubtitle: () => '',
		},
		'@/features/youtube/youtubePlaylistImport': {},
		'@/features/youtube/youtubePlaylistPagination': {},
		'@/hooks/utils/useTracedQuery': {
			useTracedQuery: () => ({}),
			useTracedInfiniteQuery: () => ({ data: { pages: [{ items, shelves }] } }),
			useTracedMutation: () => ({}),
		},
		'@/lib/config/queryClient': {},
		'@/utils/error-handling': {},
		'@/utils/toast': {},
	})
}

const screenSong = (videoId) => ({
	kind: 'song',
	videoId,
	title: 'Song',
	artistName: 'Producer',
	duration: 180,
	coverUrl: null,
})

const assertEnrichedTrack = (track) => {
	assert.equal(track.scene, 'jp_vocaloid')
	assert.equal(track.badges[0], '日V')
	assert.equal(track.youtubeSong.sourceTitle, 'Song (feat. GUMI)')
	assert.equal(track.title, 'Song')
}

test('library rows render enriched tracks and preserve liked status on VLLM', () => {
	const song = screenSong('_tSUW9QUUkE')
	const h = enrichedYouTubeScreenHarness([song])

	const { YouTubeLibraryView } = h.load(
		'features/youtube/YouTubeLibraryView.tsx',
	)

	const root = h.render(YouTubeLibraryView, {})
	const list = find(root, (node) => node.type === 'LegendList')
	const row = list.props.renderItem({ item: song })
	assertEnrichedTrack(row.props.item)
	assert.equal(row.props.item.youtubeSong.likeStatus, 'LIKE')
})

test('discovery shelves render enriched tracks and their updated scene badges', () => {
	const shelves = [{ title: 'Discover', items: [screenSong('_tSUW9QUUkE')] }]
	const h = enrichedYouTubeScreenHarness([])

	const { YouTubeDiscoverShelves } = h.load(
		'features/vv/components/YouTubeDiscoverShelves.tsx',
	)

	const root = h.render(YouTubeDiscoverShelves, { shelves })
	assertEnrichedTrack(
		find(root, (node) => node.type === 'UnifiedTrackCard').props.item,
	)
})

for (const kind of ['playlist', 'album', 'artist']) {
	test(`${kind} collection rows include enriched songs, including artist shelf tracks`, () => {
		const songs = [screenSong('_tSUW9QUUkE')]
		const shelves = [{ title: 'Top songs', items: [screenSong('voc0bDYnFw0')] }]
		const h = enrichedYouTubeScreenHarness(songs, shelves)

		const { YouTubeCollectionView } = h.load(
			'features/youtube/YouTubeCollectionView.tsx',
		)

		const root = h.render(YouTubeCollectionView, {
			collection: { kind, browseId: 'collection', title: 'Collection' },
		})

		const list = find(root, (node) => node.type === 'LegendList')
		const rows = list.props.data.filter((row) => row.kind === 'track')
		assert.equal(rows.length, kind === 'artist' ? 2 : 1)

		for (const item of rows)
			assertEnrichedTrack(list.props.renderItem({ item }).props.item)
	})
}
