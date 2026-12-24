/**
 * Offline support.
 *
 * - At install: every page and the scripts and styles each page starts with
 *   (the app shell), plus the small static files (icons, manifest).
 * - On first use: the scan worker, the PDF and OCR engines, fonts. They are
 *   cached the first time the app fetches them, and kept across deploys while
 *   the build still uses them (their file names change when they change).
 * - Never: pairing (/signal) and anything from another origin.
 *
 * Pages load from the network when it answers within a few seconds, so a new
 * deploy shows up; otherwise from the cache.
 */
import { self } from '$app/service-worker';
import { version } from '$app/env';
import { assets, immutable, prerendered } from '$app/manifest';

/** Pages and small static files, for this build. */
const SHELL = `shell-${version}`;
/** Hashed build files and versioned engines, pruned to what this build uses. */
const FILES = 'files';
const NAVIGATION_TIMEOUT_MS = 3000;

/** Where the site lives, e.g. `/` or `/pagedrop/`: this worker sits at its root. */
const BASE = new URL('./', self.location.href).pathname;
/** Build paths are relative to the site's root. */
const abs = (path: string) =>
	new URL(path.replace(/^\//, ''), self.location.origin + BASE).pathname;
const pages = prerendered.map((p) => abs(p.path)).filter((p) => !p.startsWith(`${BASE}lab`));
const staticFiles = assets.map((a) => abs(a.path));
const isVendor = (p: string) => p.startsWith(`${BASE}vendor/`);
const smallStatic = staticFiles.filter((p) => !isVendor(p));
/** Everything this build can serve from FILES. */
const cacheable = new Set([...immutable.map((f) => abs(f.path)), ...staticFiles.filter(isVendor)]);

self.addEventListener('install', (event) => {
	event.waitUntil(
		(async () => {
			const shell = await caches.open(SHELL);
			await shell.addAll([...pages, ...smallStatic]);
			// Each page's own scripts and styles, so it can start offline.
			const needed = new Set<string>();
			for (const page of pages) {
				const html = await (await shell.match(page))?.text();
				for (const m of html?.matchAll(/["'(]((?:\.{0,2}\/)+_app\/immutable\/[^"'()\s]+)/g) ?? []) {
					const path = new URL(m[1]!, self.location.origin + page).pathname;
					if (cacheable.has(path)) needed.add(path);
				}
			}
			const files = await caches.open(FILES);
			const missing = [];
			for (const path of needed) if (!(await files.match(path))) missing.push(path);
			await files.addAll(missing);
			await self.skipWaiting();
		})()
	);
});

self.addEventListener('activate', (event) => {
	event.waitUntil(
		(async () => {
			for (const key of await caches.keys()) {
				if (key !== SHELL && key !== FILES) await caches.delete(key);
			}
			const files = await caches.open(FILES);
			for (const req of await files.keys()) {
				if (!cacheable.has(new URL(req.url).pathname)) await files.delete(req);
			}
			await self.clients.claim();
		})()
	);
});

/** The page tells us what it loaded before this worker controlled it (first visit). */
self.addEventListener('message', (event) => {
	const data = event.data as { t?: string; paths?: unknown } | null;
	if (data?.t !== 'loaded' || !Array.isArray(data.paths)) return;
	const paths = data.paths.filter((p): p is string => typeof p === 'string' && cacheable.has(p));
	event.waitUntil(
		(async () => {
			const files = await caches.open(FILES);
			for (const path of paths) {
				if (await files.match(path)) continue;
				try {
					await files.add(path);
				} catch {
					// Offline or gone; it is cached the next time the app fetches it.
				}
			}
		})()
	);
});

self.addEventListener('fetch', (event) => {
	const req = event.request;
	if (req.method !== 'GET') return;
	const url = new URL(req.url);
	if (url.origin !== self.location.origin || url.pathname.startsWith('/signal')) return;
	if (!url.pathname.startsWith(BASE)) return;

	if (req.mode === 'navigate') {
		event.respondWith(page(req, url.pathname));
	} else if (cacheable.has(url.pathname)) {
		event.respondWith(cacheFirst(FILES, req, url.pathname));
	} else if (smallStatic.includes(url.pathname)) {
		event.respondWith(cacheFirst(SHELL, req, url.pathname));
	}
});

async function cacheFirst(name: string, req: Request, path: string): Promise<Response> {
	const cache = await caches.open(name);
	const hit = await cache.match(path);
	if (hit) return hit;
	const res = await fetch(req);
	if (res.ok && res.status === 200) void cache.put(path, res.clone());
	return res;
}

/** Network first with a short timeout, so a new deploy shows; the cached page otherwise. */
async function page(req: Request, path: string): Promise<Response> {
	const cache = await caches.open(SHELL);
	try {
		const res = await Promise.race([
			fetch(req),
			new Promise<never>((_, reject) =>
				setTimeout(() => reject(new Error('slow network')), NAVIGATION_TIMEOUT_MS)
			)
		]);
		if (res.ok && pages.includes(path)) void cache.put(path, res.clone());
		return res;
	} catch (err) {
		const hit = await cache.match(path);
		if (hit) return hit;
		throw err;
	}
}
