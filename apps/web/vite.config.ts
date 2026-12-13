import { defineConfig } from 'vitest/config';
import adapter from '@sveltejs/adapter-static';
import { sveltekit } from '@sveltejs/kit/vite';

export default defineConfig({
	plugins: [
		sveltekit({
			compilerOptions: {
				// Force runes mode for the project, except for libraries. Can be removed in svelte 6.
				runes: ({ filename }) =>
					filename.split(/[/\\]/).includes('node_modules') ? undefined : true
			},
			// Every route is prerendered to static HTML; app routes render on the client.
			adapter: adapter({ precompress: false, strict: true })
		})
	],
	// The server build only runs at build time to prerender pages. Bundle its
	// dependencies so pnpm's strict node_modules layout can't break resolution.
	ssr: { noExternal: true },
	test: {
		expect: { requireAssertions: true },
		include: ['src/**/*.{test,spec}.{js,ts}']
	}
});
