import { ScrollView, StyleSheet, View } from 'react-native'

import { VVFilterChip } from '@/features/vv/components/VVFilterChip'
import type { MusicSourceFilter, VVScene } from '@/features/vv/types'

const SCENES: { value: VVScene; label: string }[] = [
	{ value: 'all', label: '全部' },
	{ value: 'cn_vocaloid', label: '中V' },
	{ value: 'jp_vocaloid', label: '日V' },
	{ value: 'anime', label: '动漫' },
]

const SOURCES: { value: MusicSourceFilter; label: string }[] = [
	{ value: 'all', label: '全部来源' },
	{ value: 'bilibili', label: 'B站' },
	{ value: 'youtube', label: 'YT Music' },
]

export interface SceneFilterBarProps {
	scene: VVScene
	onSceneChange: (scene: VVScene) => void
	sourceFilter?: MusicSourceFilter
	onSourceFilterChange?: (source: MusicSourceFilter) => void
}

export function SceneFilterBar({
	scene,
	onSceneChange,
	sourceFilter = 'all',
	onSourceFilterChange,
}: SceneFilterBarProps) {
	return (
		<View style={styles.container}>
			<ScrollView
				horizontal
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={styles.chips}
			>
				{SCENES.map((entry) => (
					<VVFilterChip
						key={entry.value}
						selected={scene === entry.value}
						onPress={() => onSceneChange(entry.value)}
						accessibilityLabel={`场景：${entry.label}`}
					>
						{entry.label}
					</VVFilterChip>
				))}
			</ScrollView>
			{onSourceFilterChange && (
				<ScrollView
					horizontal
					showsHorizontalScrollIndicator={false}
					contentContainerStyle={styles.chips}
				>
					{SOURCES.map((entry) => (
						<VVFilterChip
							key={entry.value}
							compact
							selected={sourceFilter === entry.value}
							onPress={() => onSourceFilterChange(entry.value)}
							accessibilityLabel={`来源：${entry.label}`}
						>
							{entry.label}
						</VVFilterChip>
					))}
				</ScrollView>
			)}
		</View>
	)
}

const styles = StyleSheet.create({
	container: { gap: 8 },
	chips: { paddingHorizontal: 16, gap: 8 },
})
