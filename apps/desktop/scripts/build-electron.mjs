import { copyFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'

await build({
	absWorkingDir: fileURLToPath(new URL('..', import.meta.url)),
	entryPoints: {
		'main/index': 'src/main/index.ts',
		'preload/index': 'src/preload/index.ts',
	},
	outdir: 'dist',
	outExtension: { '.js': '.cjs' },
	bundle: true,
	platform: 'node',
	format: 'cjs',
	define: { 'import.meta.url': 'undefined' },
	external: ['electron', 'node:sqlite'],
	target: 'node20',
})

await copyFile(
	new URL('../../mobile/assets/images/icon.png', import.meta.url),
	new URL('../dist/icon.png', import.meta.url),
)
