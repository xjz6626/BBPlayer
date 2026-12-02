import { useRouter } from 'expo-router'
import { Platform } from 'react-native'

import { matchSearchInput, type SearchStrategy } from '@/features/vv/searchUrl'
import { getYouTubeTrackDetails } from '@/features/youtube/api'
import { bilibiliApi } from '@/lib/api/bilibili/api'
import { saveYouTubeSong } from '@/lib/services/youtubeMusic'
import { toastAndLogError } from '@/utils/error-handling'
import log from '@/utils/log'
import { returnOrThrowAsync } from '@/utils/neverthrow-utils'
import { addToQueue } from '@/utils/player'
import toast from '@/utils/toast'

export type { SearchStrategy } from '@/features/vv/searchUrl'

const logger = log.extend('Utils.Search')

type Router = ReturnType<typeof useRouter>

export function matchSearchStrategies(raw: string): Promise<SearchStrategy> {
	return matchSearchInput(raw, (b23Url) =>
		returnOrThrowAsync(bilibiliApi.getB23ResolvedUrl({ b23Url })),
	)
}

async function playYouTubeVideo(videoId: string, router: Router) {
	if (Platform.OS !== 'android') {
		toast.show('YouTube Music 播放目前仅支持 Android')

		return
	}

	toast.show('正在获取 YouTube Music 曲目…')

	try {
		const song = await getYouTubeTrackDetails(videoId)
		const track = await saveYouTubeSong(song)

		const added = await addToQueue({
			tracks: [track],
			playNow: true,
			startFromKey: track.uniqueKey,
			clearQueue: false,
			playNext: false,
		})

		if (!added) throw new Error('未能添加到播放队列')
		toast.success(`正在播放 ${track.title}`)
	} catch (error) {
		toastAndLogError(
			'获取 YouTube Music 曲目失败，已转为搜索',
			error,
			'Utils.Search',
		)
		router.navigate({
			pathname: '/playlist/remote/search-result/global/[query]',
			params: { query: videoId },
		})
	}
}

/**
 * 根据匹配到的策略进行导航
 * @param strategy 匹配到的策略
 * @param navigation react navigation 导航实例
 * @returns 0 表示匹配策略为 id/url 等，不需要添加到历史记录；1 表示为正常搜索，需要添加到历史记录
 */
export function navigateWithSearchStrategy(
	strategy: SearchStrategy,
	router: Router,
) {
	switch (strategy.type) {
		case 'YOUTUBE_PLAYLIST':
			router.navigate({
				pathname: '/youtube-music',
				params: { browseId: strategy.browseId, kind: 'playlist' },
			})

			return 0
		case 'YOUTUBE_CHANNEL':
			router.navigate({
				pathname: '/youtube-music',
				params: { browseId: strategy.channelId, kind: 'artist' },
			})

			return 0
		case 'YOUTUBE_VIDEO':
			void playYouTubeVideo(strategy.videoId, router)

			return 0
		case 'BVID':
			logger.debug('search.navigate.multi_page', {
				'bilibili.bvid': strategy.bvid,
			})
			router.navigate({
				pathname: '/playlist/remote/multipage/[bvid]',
				params: { bvid: strategy.bvid },
			})

			return 0
		case 'FAVORITE':
			logger.debug('search.navigate.favorite', { 'search.id': strategy.id })
			router.navigate({
				pathname: '/playlist/remote/favorite/[id]',
				params: { id: strategy.id },
			})

			return 0
		case 'COLLECTION':
			logger.debug('search.navigate.collection', { 'search.id': strategy.id })
			router.navigate({
				pathname: '/playlist/remote/collection/[id]',
				params: { id: strategy.id },
			})

			return 0
		case 'SERIES':
			router.navigate({
				pathname: '/playlist/remote/series/[id]',
				params: { id: strategy.id },
			})

			return 0
		case 'UPLOADER':
			logger.debug('search.navigate.uploader', { 'search.mid': strategy.mid })
			router.navigate({
				pathname: '/playlist/remote/uploader/[mid]',
				params: { mid: strategy.mid },
			})

			return 0
		case 'SEARCH':
			logger.debug('search.navigate.results', {
				'search.query': strategy.query,
			})
			router.navigate({
				pathname: '/playlist/remote/search-result/global/[query]',
				params: { query: strategy.query },
			})

			return 1
		case 'INVALID_URL_NO_CTYPE':
			toast.error('链接中未找到 ctype 参数，你确定复制全了吗？')

			return 0
		case 'B23_RESOLVE_ERROR':
			toastAndLogError('解析 b23.tv 短链接失败', strategy.error, 'Utils.Search')
			router.navigate({
				pathname: '/playlist/remote/search-result/global/[query]',
				params: { query: strategy.query },
			})

			return 1
		case 'B23_NO_BVID_ERROR':
			toastAndLogError(
				'未能从短链解析出已识别内容（BV/作者/收藏等）',
				new Error(strategy.resolvedUrl),
				'Utils.Search',
			)
			router.navigate({
				pathname: '/playlist/remote/search-result/global/[query]',
				params: { query: strategy.query },
			})

			return 1
		case 'AV_PARSE_ERROR':
			toastAndLogError(
				'解析 avid 失败',
				new Error(strategy.query),
				'Utils.Search',
			)
			router.navigate({
				pathname: '/playlist/remote/search-result/global/[query]',
				params: { query: strategy.query },
			})

			return 1
	}
}
