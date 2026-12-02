import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import test from 'node:test'
import vm from 'node:vm'

import ts from 'typescript'

const require = createRequire(
	new URL('../../../../package.json', import.meta.url),
)

const Color = require('color').default
const module = { exports: {} }

const code = ts.transpileModule(
	readFileSync(
		new URL('../../../lib/theme/vvColorPresets.ts', import.meta.url),
		'utf8',
	),
	{
		compilerOptions: {
			module: ts.ModuleKind.CommonJS,
			target: ts.ScriptTarget.ES2022,
			esModuleInterop: true,
		},
	},
).outputText

vm.runInNewContext(code, { module, exports: module.exports, require })

const { applyVVAccentPreset, VV_ACCENT_PRESETS } = module.exports

const colorPairs = [
	['primary', 'onPrimary'],
	['primaryContainer', 'onPrimaryContainer'],
	['secondary', 'onSecondary'],
	['secondaryContainer', 'onSecondaryContainer'],
	['tertiary', 'onTertiary'],
	['tertiaryContainer', 'onTertiaryContainer'],
]

// MD3 light/dark role fixtures let these pure-function tests run without React Native.
function baseColors(darkMode) {
	return darkMode
		? {
				primary: '#D0BCFF',
				onPrimary: '#381E72',
				primaryContainer: '#4F378B',
				onPrimaryContainer: '#EADDFF',
				secondary: '#CCC2DC',
				onSecondary: '#332D41',
				secondaryContainer: '#4A4458',
				onSecondaryContainer: '#E8DEF8',
				tertiary: '#EFB8C8',
				onTertiary: '#492532',
				tertiaryContainer: '#633B48',
				onTertiaryContainer: '#FFD8E4',
				inversePrimary: '#6750A4',
				inverseSurface: '#E6E0E9',
				surface: '#141218',
				background: '#141218',
				error: '#F2B8B5',
				elevation: { level0: 'transparent', level1: '#211F26' },
			}
		: {
				primary: '#6750A4',
				onPrimary: '#FFFFFF',
				primaryContainer: '#EADDFF',
				onPrimaryContainer: '#21005D',
				secondary: '#625B71',
				onSecondary: '#FFFFFF',
				secondaryContainer: '#E8DEF8',
				onSecondaryContainer: '#1D192B',
				tertiary: '#7D5260',
				onTertiary: '#FFFFFF',
				tertiaryContainer: '#FFD8E4',
				onTertiaryContainer: '#31111D',
				inversePrimary: '#D0BCFF',
				inverseSurface: '#322F35',
				surface: '#FEF7FF',
				background: '#FEF7FF',
				error: '#B3261E',
				elevation: { level0: 'transparent', level1: '#F7F2FA' },
			}
}

function assertPalette(colors) {
	for (const [background, foreground] of colorPairs) {
		assert.match(colors[background], /^#[\dA-F]{6}$/i)
		assert.match(colors[foreground], /^#[\dA-F]{6}$/i)
		assert.ok(
			Color(colors[background]).contrast(Color(colors[foreground])) >= 4.5,
			`${foreground} on ${background}`,
		)
	}

	for (const role of ['primary', 'secondary', 'tertiary']) {
		assert.ok(
			Color(colors[role]).contrast(Color(colors.surface)) >= 3,
			`${role} against surface`,
		)
	}

	assert.match(colors.inversePrimary, /^#[\dA-F]{6}$/i)
	assert.ok(
		Color(colors.inversePrimary).contrast(Color(colors.inverseSurface)) >= 3,
		'inversePrimary against inverseSurface',
	)
}

test('six named presets preserve the approved character seed colors', () => {
	assert.deepEqual(
		Array.from(VV_ACCENT_PRESETS, ({ id, color }) => [id, color]),
		[
			['miku', '#39C5BB'],
			['tianyi', '#66CCFF'],
			['teto', '#E04F6B'],
			['stardust', '#9999FF'],
			['kafu', '#5B6EF5'],
			['system', null],
		],
	)
})

for (const darkMode of [false, true]) {
	for (const { id } of VV_ACCENT_PRESETS) {
		test(`${id} / ${darkMode ? 'dark' : 'light'}: valid colors, contrast, immutable input`, () => {
			const base = baseColors(darkMode)
			const original = structuredClone(base)
			Object.freeze(base.elevation)
			Object.freeze(base)
			const result = applyVVAccentPreset(base, id, darkMode)

			assertPalette(result)
			assert.deepEqual(base, original)
			assert.equal(result.surface, base.surface)
			assert.equal(result.background, base.background)
			assert.equal(result.error, base.error)
			assert.equal(result.elevation, base.elevation)
			assert.deepEqual(result, applyVVAccentPreset(base, id, darkMode))

			if (id === 'system') {
				assert.equal(result, base, 'system returns the exact input object')
			} else {
				assert.notEqual(result, base)
			}
		})
	}
}

test('system passes through an arbitrary base palette unchanged', () => {
	const base = { ...baseColors(false), primary: '#123456', surface: '#ABCDEF' }

	assert.equal(applyVVAccentPreset(base, 'system', false), base)
	assert.equal(applyVVAccentPreset(base, 'system', true), base)
})

test('accent contrast also handles base surfaces that differ from the selected mode', () => {
	for (const darkMode of [false, true]) {
		for (const { id } of VV_ACCENT_PRESETS) {
			if (id === 'system') continue
			const base = baseColors(!darkMode)

			assertPalette(applyVVAccentPreset(base, id, darkMode))
		}
	}
})
