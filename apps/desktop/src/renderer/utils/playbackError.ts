export type PlaybackErrorCategory =
	| 'auth'
	| 'risk'
	| 'unavailable'
	| 'network'
	| 'unknown'

export interface PlaybackErrorGuidance {
	category: PlaybackErrorCategory
	summary: string
	actionHint: string
	rawMessage: string
}

type PlaybackSource = 'bilibili' | 'youtube'

interface PlaybackErrorRule {
	category: PlaybackErrorCategory
	keywords: readonly string[]
	summary: string
	actionHint: string
}

const BILIBILI_RULES: readonly PlaybackErrorRule[] = [
	{
		category: 'auth',
		keywords: ['-101', '401', 'sign in', 'cookie', '登录', '大会员', 'vip'],
		summary: 'B 站账号未登录或会话已失效',
		actionHint:
			'请在左侧栏登录或重新导入 B 站 Cookie 后重试，已缓存歌曲仍可播放',
	},
	{
		category: 'risk',
		keywords: ['-352', '-412', '412', '403', '风控', 'verify', 'captcha'],
		summary: 'B 站触发风控或访问受限',
		actionHint: '请稍后重试，或在左侧栏更新 B 站 Cookie 后重新播放',
	},
	{
		category: 'unavailable',
		keywords: [
			'-404',
			'62002',
			'no playable',
			'unsupported stream',
			'not found',
			'不可用',
			'下架',
		],
		summary: '该 B 站稿件暂无可播音频流',
		actionHint: '稿件可能已下架、设为私密或无可用分 P，可切换下一首',
	},
	{
		category: 'network',
		keywords: [
			'network',
			'timeout',
			'timed out',
			'econn',
			'enotfound',
			'fetch failed',
			'http 5',
		],
		summary: '连接 B 站音频流失败',
		actionHint: '请检查网络连接或代理设置后重试',
	},
]

const YOUTUBE_RULES: readonly PlaybackErrorRule[] = [
	{
		category: 'auth',
		keywords: [
			'sign in',
			'login_required',
			'not a bot',
			'401',
			'403',
			'age',
			'cookie',
			'session',
		],
		summary: 'YouTube Music 需要有效会话或触发验证',
		actionHint:
			'请在左侧栏登录或导入最新 YouTube 会话后重试；B 站与离线缓存不受影响',
	},
	{
		category: 'unavailable',
		keywords: [
			'invalid youtube',
			'no audio format',
			'no playable',
			'non-https',
			'unavailable',
			'private',
			'404',
			'410',
		],
		summary: '该 YouTube 曲目当前不可播放',
		actionHint: '曲目可能存在地区或版权限制，可切换下一首或改用 B 站来源',
	},
	{
		category: 'network',
		keywords: [
			'network',
			'timeout',
			'timed out',
			'econn',
			'enotfound',
			'fetch failed',
			'http 5',
			'http 429',
		],
		summary: '连接 YouTube Music 音频流失败',
		actionHint: '请检查代理节点或网络连通性后重试',
	},
]

const RULES: Record<PlaybackSource, readonly PlaybackErrorRule[]> = {
	bilibili: BILIBILI_RULES,
	youtube: YOUTUBE_RULES,
}

export function classifyPlaybackError(
	source: PlaybackSource,
	rawMessage: string,
): PlaybackErrorGuidance {
	const text = rawMessage.trim().toLowerCase()

	const rule = RULES[source].find(({ keywords }) =>
		keywords.some((keyword) => text.includes(keyword)),
	)

	if (rule)
		return {
			category: rule.category,
			summary: rule.summary,
			actionHint: rule.actionHint,
			rawMessage,
		}

	return {
		category: 'unknown',
		summary:
			source === 'bilibili' ? 'B 站音频加载失败' : 'YouTube 音频加载失败',
		actionHint: '点击播放键重试，或切换下一首',
		rawMessage,
	}
}
