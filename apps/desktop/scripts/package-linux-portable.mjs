import { execFileSync } from 'node:child_process'
import {
	chmod,
	cp,
	mkdir,
	mkdtemp,
	rename,
	rm,
	stat,
	writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createPackage } from '@electron/asar'
import { build } from 'vite'

import desktop from '../package.json' with { type: 'json' }

const desktopDir = fileURLToPath(new URL('..', import.meta.url))
const releaseDir = join(desktopDir, 'release')
const folderName = 'VVPlayer-linux-x64'
const finalDir = join(releaseDir, folderName)
const archivePath = join(releaseDir, `${folderName}-portable.tar.gz`)
const electronDist = join(desktopDir, 'node_modules/electron/dist')

const manifest = {
	name: 'vvplayer',
	productName: 'VVPlayer',
	version: desktop.version,
	main: desktop.main,
}

await rm(join(desktopDir, 'dist'), { recursive: true, force: true })

execFileSync(
	process.execPath,
	[join(desktopDir, 'scripts/build-electron.mjs')],
	{
		cwd: desktopDir,
		stdio: 'inherit',
	},
)

await build({ configFile: join(desktopDir, 'vite.config.ts') })

const stagingDir = await mkdtemp(join(releaseDir, '.linux-portable-'))
const payloadDir = join(stagingDir, folderName)
const appDir = join(stagingDir, 'app')

try {
	await cp(electronDist, payloadDir, { recursive: true })
	await mkdir(join(payloadDir, 'resources'), { recursive: true })
	await mkdir(appDir)
	await writeFile(
		join(appDir, 'package.json'),
		JSON.stringify(manifest, null, 2) + '\n',
	)
	await cp(join(desktopDir, 'dist'), join(appDir, 'dist'), { recursive: true })
	await createPackage(appDir, join(payloadDir, 'resources/app.asar'))
	await rm(join(payloadDir, 'resources/default_app.asar'), { force: true })
	await rename(join(payloadDir, 'electron'), join(payloadDir, 'vvplayer-bin'))
	await chmod(join(payloadDir, 'vvplayer-bin'), 0o755)
	await writeFile(
		join(payloadDir, 'VVPlayer'),
		`#!/bin/sh
set -eu
here=$(CDPATH= cd -- "$(dirname -- "$0")" && pwd)
set -- --ozone-platform-hint=auto --disable-gpu-sandbox "$@"
sandbox="$here/chrome-sandbox"
if [ ! -u "$sandbox" ] || [ "$(stat -c '%u' "$sandbox")" -ne 0 ]; then
	set -- --no-sandbox "$@"
fi
exec "$here/vvplayer-bin" "$@"
`,
	)
	await chmod(join(payloadDir, 'VVPlayer'), 0o755)
	await cp(
		join(desktopDir, '../mobile/assets/images/icon.png'),
		join(payloadDir, 'VVPlayer.png'),
	)
	await writeFile(
		join(payloadDir, 'VVPlayer.desktop'),
		'[Desktop Entry]\n' +
			'Type=Application\n' +
			'Name=VVPlayer\n' +
			'Comment=Bilibili 流媒体音乐播放器\n' +
			'Exec=./VVPlayer\n' +
			'Path=.\n' +
			'Icon=VVPlayer\n' +
			'Terminal=false\n' +
			'Categories=AudioVideo;Player;\n',
	)
	await mkdir(join(payloadDir, 'data'))
	await writeFile(
		join(payloadDir, 'README.txt'),
		'VVPlayer Linux x64 绿色版\n\n' +
			'解压后运行 VVPlayer 即可启动，无需安装。\n' +
			'应用数据保存在程序目录下的 data 文件夹中。\n' +
			'如需添加桌面快捷方式，请将 VVPlayer.desktop 中的 Exec 和 Path 改为本目录的绝对路径。\n',
	)
	execFileSync('tar', ['-czf', archivePath, '-C', stagingDir, folderName], {
		stdio: 'inherit',
	})
	await rm(finalDir, { recursive: true, force: true })
	await rename(payloadDir, finalDir)
} finally {
	await rm(stagingDir, { recursive: true, force: true })
}

for (const path of [
	join(finalDir, 'VVPlayer'),
	join(finalDir, 'vvplayer-bin'),
	archivePath,
]) {
	const { size } = await stat(path)
	process.stdout.write(`${path} (${size} bytes)\n`)
}
