import { appendFileSync } from 'node:fs'
import { join } from 'node:path'

export function createLogger(dataDir: string) {
	const logFile = join(dataDir, 'desktop.log')

	return (level: 'info' | 'warn' | 'error', event: string, detail?: string) => {
		const line =
			JSON.stringify({
				time: new Date().toISOString(),
				level,
				event,
				detail,
			}) + '\n'

		process.stderr.write(line)

		try {
			appendFileSync(logFile, line, { encoding: 'utf8', mode: 0o600 })
		} catch (error) {
			process.stderr.write(
				JSON.stringify({
					level: 'error',
					event: 'log_write_failed',
					detail: error instanceof Error ? error.message : String(error),
				}) + '\n',
			)
		}
	}
}

export type Logger = ReturnType<typeof createLogger>
