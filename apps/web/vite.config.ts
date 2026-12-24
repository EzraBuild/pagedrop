import { createRequire } from 'node:module';
import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';

/** Local signaling worker (`pnpm --filter @pagedrop/signal dev`), reached through /signal. */
const signalProxy = {
	'/signal': {
		target: 'ws://127.0.0.1:8787',
		ws: true,
		rewrite: (path: string) => path.replace(/^\/signal/, '')
	}
};

// `pnpm dev:lan` (--mode lan): serve over HTTPS on the local network so a real
// phone can open the app (WebCrypto needs a secure context). Throwaway self-signed cert.
const modeArg = process.argv.indexOf('--mode');
const lan = modeArg >= 0 && process.argv[modeArg + 1] === 'lan';
const lanPlugins = lan ? [(await import('@vitejs/plugin-basic-ssl')).default()] : [];

/**
 * Where the site lives: empty for the root of a domain, or a path such as
 * `/pagedrop` for GitHub Pages (https://<owner>.github.io/pagedrop/).
 */
const base = basePath(process.env.BASE_PATH ?? '');

function basePath(value: string): '' | `/${string}` {
	if (value === '') return '';
	if (/^\/[^/](.*[^/])?$/.test(value)) return value as `/${string}`;
	throw new Error(`BASE_PATH must start with / and not end with one (got "${value}")`);
}

/**
 * The OCR engine is served from a folder named for its versions (see scripts/vendor-ocr.mjs),
 * so the offline cache can keep it across deploys and never mixes two versions.
 */
const require = createRequire(import.meta.url);
const ocrVersion = ['tesseract.js', '@tesseract.js-data/eng', '@tesseract.js-data/amh']
	.map((name) => (require(`${name}/package.json`) as { version: string }).version)
	.join('-');

export default defineConfig({
	define: { __OCR_BASE__: JSON.stringify(`${base}/vendor/ocr-${ocrVersion}`) },
	plugins: [
		...lanPlugins,
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Every route is prerendered to static HTML; app routes render on the client.
			adapter: adapter({ precompress: false, strict: true }),
			paths: { base }
		})
	],
	// The server build only runs at build time to prerender pages. Bundle its
	// dependencies so pnpm's strict node_modules layout can't break resolution.
	ssr: { noExternal: true },
	server: { proxy: signalProxy },
	preview: { proxy: signalProxy },
	test: {
		expect: { requireAssertions: true },
		include: ['src/**/*.{test,spec}.{js,ts}']
	}
});
