import { execFileSync } from 'node:child_process'
import {
	cp,
	mkdir,
	mkdtemp,
	readFile,
	rename,
	rm,
	stat,
	writeFile,
} from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { createPackage } from '@electron/asar'
import { downloadArtifact } from '@electron/get'
import electronChecksums from 'electron/checksums.json' with { type: 'json' }
import { imagesToIco } from 'png-to-ico'
import { readPNG, resize } from 'png-to-ico/lib/png.js'
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit'
import { build } from 'vite'

import desktop from '../package.json' with { type: 'json' }

const desktopDir = fileURLToPath(new URL('..', import.meta.url))
const distDir = join(desktopDir, 'dist')
const buildDir = join(desktopDir, 'build')
const releaseDir = join(desktopDir, 'release')
const folderName = 'VVPlayer-win32-x64'
const zipName = `${folderName}-portable.zip`
const executableName = 'VVPlayer.exe'
const iconPath = join(buildDir, 'VVPlayer.ico')

const manifest = {
	name: 'vvplayer',
	productName: 'VVPlayer',
	version: desktop.version,
	main: desktop.main,
}

async function downloadWindowsElectron() {
	const artifact = {
		version: desktop.devDependencies.electron,
		artifactName: 'electron',
		platform: 'win32',
		arch: 'x64',
		checksums: electronChecksums,
	}

	try {
		return await downloadArtifact({
			...artifact,
			downloadOptions: { signal: AbortSignal.timeout(120_000) },
		})
	} catch (error) {
		process.stderr.write(
			`Electron download failed (${String(error)}). Trying npmmirror.\n`,
		)

		return downloadArtifact({
			...artifact,
			downloadOptions: { signal: AbortSignal.timeout(120_000) },
			mirrorOptions: { mirror: 'https://npmmirror.com/mirrors/electron/' },
		})
	}
}

async function brandExecutable(executablePath, icon) {
	// Changing PE resources invalidates the upstream Authenticode signature.
	const executable = NtExecutable.from(await readFile(executablePath), {
		ignoreCert: true,
	})

	const resources = NtExecutableResource.from(executable)
	const icons = Data.IconFile.from(icon).icons.map(({ data }) => data)
	const groups = Resource.IconGroupEntry.fromEntries(resources.entries)
	const versions = Resource.VersionInfo.fromEntries(resources.entries)

	if (!groups.length || !versions.length) {
		throw new Error('Electron executable is missing icon or version resources')
	}

	for (const { id, lang } of groups) {
		Resource.IconGroupEntry.replaceIconsForResource(
			resources.entries,
			id,
			lang,
			icons,
		)
	}

	const windowsVersion = `${manifest.version}.0`

	for (const version of versions) {
		version.setFileVersion(windowsVersion)
		version.setProductVersion(windowsVersion)

		for (const language of version.getAllLanguagesForStringValues()) {
			version.setStringValues(language, {
				ProductName: manifest.productName,
				FileDescription: 'VVPlayer Desktop',
				OriginalFilename: executableName,
				InternalName: manifest.productName,
				CompanyName: manifest.productName,
				FileVersion: windowsVersion,
				ProductVersion: windowsVersion,
			})
		}

		version.outputToResourceEntries(resources.entries)
	}

	resources.outputResource(executable)
	await writeFile(executablePath, Buffer.from(executable.generate()))
}

await rm(distDir, { recursive: true, force: true })

execFileSync(
	process.execPath,
	[join(desktopDir, 'scripts/build-electron.mjs')],
	{
		cwd: desktopDir,
		stdio: 'inherit',
	},
)

await build({ configFile: join(desktopDir, 'vite.config.ts') })

const sourceIcon = await readPNG(
	join(desktopDir, '../mobile/assets/images/icon.png'),
)

const iconSizes = [16, 24, 32, 48, 64, 128, 256]

const icon = imagesToIco(
	iconSizes.map((size) => resize(sourceIcon, size, size)),
)

await mkdir(buildDir, { recursive: true })

await writeFile(iconPath, icon)

const electronZip = await downloadWindowsElectron()

await mkdir(releaseDir, { recursive: true })

const stagingDir = await mkdtemp(join(releaseDir, '.portable-'))
const payloadDir = join(stagingDir, folderName)
const finalDir = join(releaseDir, folderName)
const finalZip = join(releaseDir, zipName)

try {
	execFileSync('/usr/bin/unzip', ['-q', electronZip, '-d', payloadDir], {
		stdio: 'inherit',
	})
	const appDir = join(stagingDir, 'app')
	await mkdir(appDir)
	await writeFile(
		join(appDir, 'package.json'),
		JSON.stringify(manifest, null, 2) + '\n',
	)
	await cp(distDir, join(appDir, 'dist'), { recursive: true })
	await cp(iconPath, join(appDir, 'dist/VVPlayer.ico'))
	await createPackage(appDir, join(payloadDir, 'resources/app.asar'))
	await rm(join(payloadDir, 'resources/default_app.asar'), { force: true })

	const executablePath = join(payloadDir, executableName)
	await rename(join(payloadDir, 'electron.exe'), executablePath)
	await brandExecutable(executablePath, icon)
	await mkdir(join(payloadDir, 'data'))
	await writeFile(
		join(payloadDir, 'README.txt'),
		'\uFEFFVVPlayer Windows x64 便携版\r\n\r\n' +
			'将整个压缩包解压到可写目录，然后双击 VVPlayer.exe 即可运行，无需安装。\r\n' +
			'所有应用数据均保存在 VVPlayer.exe 同目录下的 data 文件夹中。\r\n',
	)

	execFileSync('/usr/bin/zip', ['-r', '-q', zipName, folderName], {
		cwd: stagingDir,
		stdio: 'inherit',
	})
	await rm(finalDir, { recursive: true, force: true })
	await rename(payloadDir, finalDir)
	await rename(join(stagingDir, zipName), finalZip)
} finally {
	await rm(stagingDir, { recursive: true, force: true })
}

for (const path of [iconPath, join(finalDir, executableName), finalZip]) {
	const { size } = await stat(path)
	process.stdout.write(`${path} (${size} bytes)\n`)
}
