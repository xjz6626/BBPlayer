import { execFileSync, spawn } from 'node:child_process'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createServer } from 'vite'

const desktopDir = fileURLToPath(new URL('..', import.meta.url))

execFileSync(
	process.execPath,
	[join(desktopDir, 'scripts/build-electron.mjs')],
	{
		cwd: desktopDir,
		stdio: 'inherit',
	},
)

const server = await createServer({
	configFile: join(desktopDir, 'vite.config.ts'),
	server: { host: '127.0.0.1' },
})

await server.listen()

process.env.VITE_DEV_SERVER_URL = server.resolvedUrls.local[0]

const electron = spawn(
	join(desktopDir, 'node_modules/electron/dist/electron'),
	['--ozone-platform-hint=auto', '--disable-gpu-sandbox', '.'],
	{ cwd: desktopDir, stdio: 'inherit' },
)

const shutdown = () => {
	electron.kill('SIGTERM')
}

process.on('SIGINT', shutdown)

process.on('SIGTERM', shutdown)

try {
	const exitCode = await new Promise((resolve, reject) => {
		electron.once('error', reject)
		electron.once('exit', (code) => resolve(code ?? 1))
	})

	process.exitCode = exitCode
} finally {
	await server.close()
}
