import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('..', import.meta.url))
const compiler = resolve(root, 'node_modules/tsrs/bin/tsrs')
const desktopConfig = resolve(root, 'apps/desktop/tsconfig.json')

const solution = JSON.parse(
	readFileSync(resolve(root, 'tsconfig.json'), 'utf8'),
)

const desktop = JSON.parse(readFileSync(desktopConfig, 'utf8'))

const desktopProjects = new Set([
	desktopConfig,
	...desktop.references.map(({ path }) => resolve(root, 'apps/desktop', path)),
])

const remainingProjects = solution.references
	.map(({ path }) => resolve(root, path))
	.filter((path) => !desktopProjects.has(path))

const args = process.argv.slice(2)
const options = { cwd: root, stdio: 'inherit' }

// Build mode requires declarations for projects in the desktop reference graph.
execFileSync(
	process.execPath,
	[compiler, '--build', '--emitDeclarationOnly', desktopConfig, ...args],
	options,
)

execFileSync(
	process.execPath,
	[compiler, '--build', '--noEmit', ...remainingProjects, ...args],
	options,
)
