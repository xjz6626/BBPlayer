import type { PlaylistImportResult } from '@shared/ipc'
import { Download } from 'lucide-react'
import { useState } from 'react'

import { LibraryTabs } from '@/components/LibraryControls'
import type { SimilarRadioAction } from '@/components/TrackRow'
import { BiliLibrary } from '@/pages/library/BiliLibrary'
import {
	ExternalImportPanel,
	ImportSummary,
} from '@/pages/library/ExternalImportPanel'
import { LocalPlaylists } from '@/pages/library/LocalPlaylists'
import { YtmLibrary } from '@/pages/library/YtmLibrary'

const TABS = [
	{ id: 'local', label: '本地歌单' },
	{ id: 'bilibili', label: 'B 站媒体库' },
	{ id: 'youtube', label: 'YT Music 媒体库' },
	{ id: 'import', label: '外部歌单导入' },
] as const

export function LibraryPage({ similar }: { similar: SimilarRadioAction }) {
	const [tab, setTab] = useState<(typeof TABS)[number]['id']>('local')
	const [selected, setSelected] = useState<string | null>(null)
	const [imported, setImported] = useState<PlaylistImportResult | null>(null)

	return (
		<div className='page-content library-page'>
			<header className='page-header'>
				<div className='page-title'>
					<span className='page-eyebrow'>Library</span>
					<h1>音乐库</h1>
				</div>
				{tab !== 'import' && (
					<button
						type='button'
						className='button'
						onClick={() => setTab('import')}
					>
						<Download /> 导入歌单
					</button>
				)}
			</header>
			<LibraryTabs
				label='音乐库来源'
				items={TABS}
				value={tab}
				onChange={setTab}
			/>
			{tab === 'local' && (
				<>
					{imported?.playlist.id === selected && (
						<ImportSummary result={imported} />
					)}
					<LocalPlaylists
						selected={selected}
						setSelected={setSelected}
						similar={similar}
					/>
				</>
			)}
			{tab === 'bilibili' && <BiliLibrary similar={similar} />}
			{tab === 'youtube' && <YtmLibrary similar={similar} />}
			{tab === 'import' && (
				<ExternalImportPanel
					onImported={(result) => {
						setImported(result)
						setSelected(result.playlist.id)
						setTab('local')
					}}
				/>
			)}
		</div>
	)
}
