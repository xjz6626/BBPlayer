import assert from 'node:assert/strict'
import { readFile, stat } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'

import { extractFile, listPackage } from '@electron/asar'
import { Data, NtExecutable, NtExecutableResource, Resource } from 'resedit'

const desktopDir = fileURLToPath(new URL('..', import.meta.url))
const releaseDir = join(desktopDir, 'release/VVPlayer-win32-x64')
const sizes = [16, 24, 32, 48, 64, 128, 256]
const dimensions = sizes.map((size) => `${size}x${size}`)
const iconDimensions = ({ width, height }) => `${width || 256}x${height || 256}`

const icon = Data.IconFile.from(
	await readFile(join(desktopDir, 'build/VVPlayer.ico')),
)

assert.deepEqual(icon.icons.map(iconDimensions), dimensions)

const executable = NtExecutable.from(
	await readFile(join(releaseDir, 'VVPlayer.exe')),
)

const { entries } = NtExecutableResource.from(executable)
const groups = Resource.IconGroupEntry.fromEntries(entries)

assert.ok(groups.length > 0, 'Missing PE icon group')

for (const group of groups) {
	assert.deepEqual(group.icons.map(iconDimensions), dimensions)
	assert.equal(group.getIconItemsFromEntries(entries).length, sizes.length)
}

const versions = Resource.VersionInfo.fromEntries(entries)

assert.ok(versions.length > 0, 'Missing PE version info')

const expected = {
	ProductName: 'VVPlayer',
	FileDescription: 'VVPlayer Desktop',
	OriginalFilename: 'VVPlayer.exe',
	InternalName: 'VVPlayer',
	CompanyName: 'VVPlayer',
	FileVersion: '0.1.0.0',
	ProductVersion: '0.1.0.0',
}

for (const version of versions) {
	const languages = version.getAllLanguagesForStringValues()
	assert.ok(languages.length > 0, 'Missing PE version strings')

	for (const language of languages) {
		const strings = version.getStringValues(language)

		for (const [name, value] of Object.entries(expected)) {
			assert.equal(strings[name], value, name)
		}
	}
}

const archive = join(releaseDir, 'resources/app.asar')
const files = new Set(listPackage(archive))

for (const path of [
	'/dist/main/index.cjs',
	'/dist/preload/index.cjs',
	'/dist/renderer/index.html',
	'/dist/icon.png',
	'/dist/VVPlayer.ico',
]) {
	assert.ok(files.has(path), `Missing ${path} in app.asar`)
}

assert.deepEqual(JSON.parse(extractFile(archive, 'package.json').toString()), {
	name: 'vvplayer',
	productName: 'VVPlayer',
	version: '0.1.0',
	main: 'dist/main/index.cjs',
})

assert.ok((await stat(join(releaseDir, 'data'))).isDirectory())

assert.match(
	await readFile(join(releaseDir, 'README.txt'), 'utf8'),
	/VVPlayer\.exe.*data/s,
)

process.stdout.write(
	'Verified PE version strings, seven ICO/PE icon sizes, ASAR contents, data/ and README.txt.\n',
)
