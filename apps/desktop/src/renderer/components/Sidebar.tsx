import type { AuthState } from '@shared/ipc'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
	ChartNoAxesColumn,
	Compass,
	Cookie,
	LibraryBig,
	LogIn,
	LogOut,
	Radio,
	Search,
	Settings,
	UserRound,
} from 'lucide-react'
import { useState } from 'react'

import { BiliCookieModal } from '@/components/BiliCookieModal'
import { FeedStatus, IconButton, Spinner } from '@/components/Controls'
import { CoverImage } from '@/components/CoverImage'
import { YouTubeSessionModal } from '@/components/YouTubeSessionModal'
import { authQuery } from '@/hooks/useDesktopData'
import { playerStore } from '@/stores/usePlayerStore'
import { errorMessage } from '@/utils/format'

const NAV_ITEMS = [
	{ id: 'discover', label: '首页发现', icon: Compass, group: 'explore' },
	{ id: 'search', label: '全局搜索', icon: Search, group: 'explore' },
	{ id: 'roaming', label: 'VV 漫游', icon: Radio, group: 'explore' },
	{ id: 'library', label: '音乐库', icon: LibraryBig, group: 'mine' },
	{ id: 'stats', label: '统计与历史', icon: ChartNoAxesColumn, group: 'mine' },
	{ id: 'settings', label: '设置', icon: Settings, group: 'mine' },
] as const

const NAV_GROUPS = [
	{ id: 'explore', label: '探索' },
	{ id: 'mine', label: '我的' },
] as const

export type DesktopPage = (typeof NAV_ITEMS)[number]['id']

type AuthAction = () => Promise<AuthState>

interface AccountCardProps {
	name: string
	source: keyof AuthState
	profile: AuthState[keyof AuthState]
	isBusy: boolean
	onLogin: () => void
	onLogout: () => void
	onImport?: () => void
}

function AccountCard({
	name,
	source,
	profile,
	isBusy,
	onLogin,
	onLogout,
	onImport,
}: AccountCardProps) {
	const actionLabel = (profile ? '退出 ' : '登录 ') + name

	return (
		<section
			className='account-card'
			aria-label={name}
			data-source={source}
			data-signed-in={Boolean(profile)}
		>
			<div className='account-identity'>
				<CoverImage
					url={profile?.avatarUrl}
					className='account-avatar'
					fallback={<UserRound />}
				/>
				<div className='account-copy'>
					<strong>{name}</strong>
					<span title={profile?.name}>{profile?.name ?? '游客模式'}</span>
				</div>
			</div>
			<div className='account-actions'>
				<button
					type='button'
					className='button'
					disabled={isBusy}
					onClick={profile ? onLogout : onLogin}
					aria-label={actionLabel}
					title={actionLabel}
				>
					{profile ? <LogOut /> : <LogIn />}
					<span>{profile ? '退出登录' : '登录'}</span>
				</button>
				{onImport && (
					<IconButton
						label={'导入 ' + name + ' Cookie/JSON'}
						onClick={onImport}
						disabled={isBusy}
					>
						<Cookie />
					</IconButton>
				)}
			</div>
		</section>
	)
}

interface SidebarProps {
	page: DesktopPage
	onNavigate: (page: DesktopPage) => void
}

export function Sidebar({ page, onNavigate }: SidebarProps) {
	const queryClient = useQueryClient()
	const { data: auth, error, isPending, refetch } = useQuery(authQuery)
	const [cookieOpen, setCookieOpen] = useState(false)
	const [youtubeSessionOpen, setYoutubeSessionOpen] = useState(false)

	const {
		mutate,
		reset,
		error: authError,
		isPending: isAuthBusy,
	} = useMutation({
		mutationFn: (action: AuthAction) => action(),
		gcTime: 0,
		onSuccess: (state) => {
			queryClient.setQueryData(authQuery.queryKey, state)
			setCookieOpen(false)
			setYoutubeSessionOpen(false)
			void queryClient.invalidateQueries({ queryKey: ['catalog'] })
			void queryClient.invalidateQueries({
				queryKey: ['library'],
				refetchType: 'active',
			})
			void queryClient.invalidateQueries({ queryKey: ['comments'] })
			void queryClient.invalidateQueries({ queryKey: ['comment-replies'] })
		},
		onError: (failure) => {
			if (!cookieOpen)
				playerStore.getState().pushToast(errorMessage(failure), 'error')
		},
	})

	const bridge = window.vvplayer.auth

	return (
		<aside className='sidebar glass'>
			<div className='brand'>
				<img
					src='./icon.png'
					className='brand-icon'
					alt='T3 × M2'
				/>
				<div className='brand-copy'>
					<strong>VVPlayer</strong>
					<small>Bilibili × YouTube Music</small>
				</div>
			</div>
			<nav
				className='sidebar-nav'
				aria-label='主导航'
			>
				{NAV_GROUPS.map((group) => (
					<section
						key={group.id}
						className='sidebar-group'
						aria-labelledby={'nav-group-' + group.id}
					>
						<h2 id={'nav-group-' + group.id}>{group.label}</h2>
						{NAV_ITEMS.map(
							({ id, label, icon: Icon, group: itemGroup }) =>
								itemGroup === group.id && (
									<button
										key={id}
										type='button'
										aria-current={id === page ? 'page' : undefined}
										title={label}
										onClick={() => onNavigate(id)}
									>
										<Icon aria-hidden='true' />
										<span>{label}</span>
									</button>
								),
						)}
					</section>
				))}
			</nav>
			<div className='accounts'>
				<h2>账号</h2>
				{!auth && (
					<FeedStatus
						busy={isPending}
						error={error}
						onRetry={() => void refetch()}
						empty={false}
						emptyMessage=''
					/>
				)}
				{auth && (
					<>
						<AccountCard
							name='Bilibili'
							source='bilibili'
							profile={auth.bilibili}
							isBusy={isAuthBusy}
							onLogin={() => mutate(() => bridge.loginBilibili())}
							onLogout={() => mutate(() => bridge.logoutBilibili())}
							onImport={() => {
								reset()
								setCookieOpen(true)
							}}
						/>
						<AccountCard
							name='YouTube Music'
							source='youtube'
							profile={auth.youtube}
							isBusy={isAuthBusy}
							onLogin={() => mutate(() => bridge.loginYouTube())}
							onLogout={() => mutate(() => bridge.logoutYouTube())}
							onImport={() => {
								reset()
								setYoutubeSessionOpen(true)
							}}
						/>
					</>
				)}
				{isAuthBusy && (
					<div
						role='status'
						className='account-progress'
					>
						<Spinner /> 正在更新账号
					</div>
				)}
			</div>
			{cookieOpen && (
				<BiliCookieModal
					busy={isAuthBusy}
					error={authError && errorMessage(authError)}
					onClose={() => {
						reset()
						setCookieOpen(false)
					}}
					onImport={(cookie) =>
						mutate(() => bridge.importBilibiliCookie(cookie), {
							onSuccess: reset,
						})
					}
				/>
			)}
			{youtubeSessionOpen && (
				<YouTubeSessionModal
					busy={isAuthBusy}
					error={authError && errorMessage(authError)}
					onClose={() => {
						reset()
						setYoutubeSessionOpen(false)
					}}
					onImport={(input) =>
						mutate(() => bridge.importYouTubeSession(input), {
							onSuccess: reset,
						})
					}
				/>
			)}
		</aside>
	)
}
