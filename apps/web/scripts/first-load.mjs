// First-load budget: what each page downloads before anything lazy runs, gzipped.
// Follows the built HTML (scripts, modulepreloads, styles), every static import
// from there, and the fonts the styles reference. Lazy imports (pdf-lib, OCR,
// the scan worker) are not counted: they load on use. Fails over the budget.
// Run after `pnpm build`: node scripts/first-load.mjs
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';

const BUDGET = 300 * 1024;
const root = join(dirname(fileURLToPath(import.meta.url)), '../build');
const pages = { '/': 'index.html', '/app': 'app.html', '/p': 'p.html' };

/** Bytes over the wire: gzip for text, as-is for already-compressed fonts. */
const wire = (file) => {
	const bytes = readFileSync(file);
	return /\.(woff2?|png|jpg|webp)$/.test(file) ? bytes.length : gzipSync(bytes).length;
};

function refsOf(file) {
	const text = readFileSync(file, 'utf8');
	const out = [];
	if (file.endsWith('.html')) {
		for (const m of text.matchAll(/(?:href|src)="([^"]+\.(?:js|css))"/g)) out.push(m[1]);
		// The inline boot script: import("./_app/immutable/entry/start.X.js")
		for (const m of text.matchAll(/import\("([^"]+\.js)"\)/g)) out.push(m[1]);
	} else if (file.endsWith('.js')) {
		// Static imports only (minified: import{a}from"./x.js" or import"./x.js").
		for (const m of text.matchAll(
			/(?:^|[;\s}])import\s*(?:[\w$*{}\s,]+from\s*)?["']([^"']+\.js)["']/g
		))
			out.push(m[1]);
		// Vite's preload list for a dynamic import is not a static import; skip __vite__mapDeps.
		for (const m of text.matchAll(
			/(?:^|[;\s}])export\s*(?:[\w$*{}\s,]+)?from\s*["']([^"']+\.js)["']/g
		))
			out.push(m[1]);
	} else if (file.endsWith('.css')) {
		for (const m of text.matchAll(/url\(([^)]+\.woff2?)\)/g)) out.push(m[1].replace(/["']/g, ''));
	}
	return out;
}

let failed = false;
for (const [route, html] of Object.entries(pages)) {
	const start = join(root, html);
	if (!existsSync(start)) throw new Error(`Missing ${html}: run the build first.`);
	const seen = new Set();
	const queue = [start];
	while (queue.length) {
		const file = queue.pop();
		if (seen.has(file) || !existsSync(file)) continue;
		seen.add(file);
		for (const ref of refsOf(file)) {
			const target = ref.startsWith('/') ? join(root, ref) : join(dirname(file), ref);
			if (existsSync(target)) queue.push(target);
		}
	}
	const sizes = [...seen].map((f) => ({ f: relative(root, f), b: wire(f) }));
	const total = sizes.reduce((n, s) => n + s.b, 0);
	const fonts = sizes.filter((s) => /woff2?$/.test(s.f)).reduce((n, s) => n + s.b, 0);
	const ok = total <= BUDGET;
	failed ||= !ok;
	console.log(
		`${ok ? 'ok  ' : 'OVER'} ${route.padEnd(5)} ${(total / 1024).toFixed(1).padStart(6)} KB ` +
			`(${sizes.length} files, fonts ${(fonts / 1024).toFixed(1)} KB) budget ${BUDGET / 1024} KB`
	);
}
if (failed) {
	console.error('First load is over budget.');
	process.exit(1);
}
