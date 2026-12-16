import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { build } from 'esbuild'

const directory = mkdtempSync(
	join(dirname(fileURLToPath(import.meta.url)), '.mobile-restore-'),
)

try {
	const output = await build({
		absWorkingDir: new URL('..', import.meta.url).pathname,
		entryPoints: ['scripts/mobile-restore-smoke.ts'],
		bundle: true,
		platform: 'node',
		format: 'cjs',
		write: false,
		external: ['electron', 'node:sqlite'],
		target: 'node20',
	})

	const bundlePath = join(directory, 'mobile-restore-smoke.cjs')
	writeFileSync(bundlePath, output.outputFiles[0].contents)
	const require = createRequire(import.meta.url)
	await require(bundlePath)
} finally {
	rmSync(directory, { recursive: true, force: true })
}
