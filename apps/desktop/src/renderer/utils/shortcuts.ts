export {
	CUSTOMIZABLE_SHORTCUT_ACTIONS,
	DEFAULT_SHORTCUTS,
	SHORTCUT_LABELS,
	eventToShortcutCombo,
	formatShortcutCombo,
	isShortcutAllowedInEditable,
	isValidShortcutCombo,
	matchDesktopShortcut,
	resolveShortcutBindings,
	type CustomizableShortcutAction,
	type DesktopShortcutAction,
	type ShortcutBindings,
	type ShortcutInput,
} from '@shared/shortcuts'

const SHORTCUT_RECORDER_SELECTOR = '[data-shortcut-recorder="true"]'

export function isEditableOrInteractiveTarget(
	target: EventTarget | null,
): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable ||
			Boolean(target.closest('input, textarea, select, button, a, dialog')))
	)
}

export function isTextEditableTarget(target: EventTarget | null): boolean {
	return (
		target instanceof HTMLElement &&
		(target.isContentEditable ||
			Boolean(target.closest('input, textarea, select')))
	)
}

export function isDialogTarget(target: EventTarget | null): boolean {
	return target instanceof HTMLElement && Boolean(target.closest('dialog'))
}

export function isShortcutRecorderActive(target: EventTarget | null): boolean {
	const { activeElement } = document

	return (
		(target instanceof HTMLElement &&
			Boolean(target.closest(SHORTCUT_RECORDER_SELECTOR))) ||
		(activeElement instanceof HTMLElement &&
			Boolean(activeElement.closest(SHORTCUT_RECORDER_SELECTOR)))
	)
}
