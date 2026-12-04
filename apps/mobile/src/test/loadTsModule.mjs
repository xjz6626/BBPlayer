import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import vm from 'node:vm'

import ts from 'typescript'

const source = new URL('../', import.meta.url)
const require = createRequire(new URL('../../package.json', import.meta.url))

/** Execute production TS in Node with injected native boundaries, without patching module globals. */
export function tsModuleLoader(dependencies = {}) {
	const modules = new Map()

	function load(path) {
		const file = path instanceof URL ? path : new URL(path, source)

		if (modules.has(file.href)) return modules.get(file.href)
		const module = { exports: {} }
		modules.set(file.href, module.exports)

		const code = ts.transpileModule(readFileSync(file, 'utf8'), {
			compilerOptions: {
				module: ts.ModuleKind.CommonJS,
				target: ts.ScriptTarget.ES2022,
				jsx: ts.JsxEmit.ReactJSX,
			},
			fileName: fileURLToPath(file),
		}).outputText

		vm.runInNewContext(
			code,
			{
				module,
				exports: module.exports,
				Error,
				AbortController,
				TypeError,
				Date,
				Set,
				Map,
				Promise,
				setTimeout,
				clearTimeout,
				require: (name) => {
					if (name in dependencies) return dependencies[name]

					if (name.startsWith('@/')) return load(`${name.slice(2)}.ts`)

					if (name.startsWith('.')) return load(new URL(`${name}.ts`, file))

					return require(name)
				},
			},
			{ filename: fileURLToPath(file) },
		)

		return module.exports
	}

	return load
}

export const plain = (value) => JSON.parse(JSON.stringify(value))
