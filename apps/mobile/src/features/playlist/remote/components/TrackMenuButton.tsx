import { IconButton } from 'react-native-paper'

import { MenuView } from '@/components/common/FunctionalMenu'
import { useMenuActions } from '@/hooks/ui/useMenuActions'

import type { TrackMenuItem } from './PlaylistItem'

interface TrackMenuButtonProps {
	menuItems: TrackMenuItem[]
	accessibilityLabel: string
	testID?: string
}

export function TrackMenuButton({
	menuItems,
	accessibilityLabel,
	testID,
}: TrackMenuButtonProps) {
	const menuActions = useMenuActions(
		menuItems.map(({ leadingIcon, ...item }) => ({
			...item,
			image: leadingIcon,
		})),
	)

	return (
		<MenuView {...menuActions}>
			<IconButton
				icon='dots-vertical'
				size={20}
				accessibilityLabel={accessibilityLabel}
				testID={testID}
			/>
		</MenuView>
	)
}
