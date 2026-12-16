import { fileURLToPath } from 'node:url'

import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

export default defineConfig({
	root: fileURLToPath(new URL('./src/renderer', import.meta.url)),
	base: './',
	plugins: [react()],
	resolve: {
		alias: {
			'@': fileURLToPath(new URL('./src/renderer', import.meta.url)),
			'@shared': fileURLToPath(new URL('./src/shared', import.meta.url)),
		},
	},
	build: {
		outDir: '../../dist/renderer',
		emptyOutDir: true,
	},
})
