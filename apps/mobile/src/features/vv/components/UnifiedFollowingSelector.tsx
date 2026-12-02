import { FlatList, StyleSheet, View } from 'react-native'
import { Avatar, Text, TouchableRipple, useTheme } from 'react-native-paper'

import ActivityIndicator from '@/components/common/ActivityIndicator'
import type { UnifiedFollowedCreator } from '@/features/vv/dynamicFeed'

interface UnifiedFollowingSelectorProps {
	creators: UnifiedFollowedCreator[]
	selectedKey?: string
	onSelect: (creator?: UnifiedFollowedCreator) => void
	hasNextPage: boolean
	isFetchingNextPage: boolean
	onEndReached: () => void
}

export function UnifiedFollowingSelector({
	creators,
	selectedKey,
	onSelect,
	hasNextPage,
	isFetchingNextPage,
	onEndReached,
}: UnifiedFollowingSelectorProps) {
	const { colors } = useTheme()

	return (
		<View
			style={[styles.container, { borderBottomColor: colors.outlineVariant }]}
		>
			<FlatList
				horizontal
				data={creators}
				keyExtractor={(creator) => creator.key}
				showsHorizontalScrollIndicator={false}
				contentContainerStyle={styles.content}
				extraData={selectedKey}
				ListHeaderComponent={
					<TouchableRipple
						style={[
							styles.button,
							!selectedKey && { backgroundColor: colors.primaryContainer },
						]}
						onPress={() => onSelect()}
						accessibilityRole='button'
						accessibilityLabel='全部关注作者'
						accessibilityState={{ selected: !selectedKey }}
					>
						<View style={styles.person}>
							<Avatar.Icon
								size={42}
								icon='apps'
							/>
							<Text variant='labelSmall'>全部</Text>
						</View>
					</TouchableRipple>
				}
				renderItem={({ item }) => {
					const selected = item.key === selectedKey
					const bilibili = item.source === 'bilibili'

					return (
						<TouchableRipple
							style={[
								styles.button,
								selected && { backgroundColor: colors.primaryContainer },
							]}
							onPress={() => onSelect(selected ? undefined : item)}
							accessibilityRole='button'
							accessibilityLabel={`${item.name}，${bilibili ? 'B站' : 'YouTube Music'}`}
							accessibilityState={{ selected }}
						>
							<View style={styles.person}>
								<View>
									{item.avatarUrl ? (
										<Avatar.Image
											size={42}
											source={{ uri: item.avatarUrl }}
										/>
									) : (
										<Avatar.Text
											size={42}
											label={item.name.slice(0, 1)}
										/>
									)}
									<View
										style={[
											styles.platform,
											{
												backgroundColor: bilibili
													? colors.secondaryContainer
													: colors.tertiaryContainer,
												borderColor: colors.surface,
											},
										]}
									>
										<Text
											style={[
												styles.platformText,
												{
													color: bilibili
														? colors.onSecondaryContainer
														: colors.onTertiaryContainer,
												},
											]}
										>
											{bilibili ? 'B' : 'Y'}
										</Text>
									</View>
								</View>
								<Text
									variant='labelSmall'
									numberOfLines={1}
									style={styles.name}
								>
									{item.name}
								</Text>
							</View>
						</TouchableRipple>
					)
				}}
				onEndReached={() => {
					if (hasNextPage && !isFetchingNextPage) onEndReached()
				}}
				onEndReachedThreshold={0.5}
				ListFooterComponent={
					isFetchingNextPage ? (
						<ActivityIndicator
							size='small'
							style={styles.loading}
						/>
					) : undefined
				}
			/>
		</View>
	)
}

const styles = StyleSheet.create({
	container: { borderBottomWidth: StyleSheet.hairlineWidth },
	content: { paddingHorizontal: 10, paddingVertical: 8, gap: 6 },
	button: { width: 68, borderRadius: 12, overflow: 'hidden' },
	person: { paddingVertical: 4, alignItems: 'center', gap: 5 },
	name: { width: 62, textAlign: 'center' },
	platform: {
		position: 'absolute',
		right: -4,
		bottom: -3,
		width: 20,
		height: 20,
		borderRadius: 10,
		borderWidth: 2,
		alignItems: 'center',
		justifyContent: 'center',
	},
	platformText: { fontSize: 10, fontWeight: '700', lineHeight: 14 },
	loading: { width: 48, alignSelf: 'center' },
})
