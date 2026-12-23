// Renders the PNG app icons from static/icons/*.svg. Run after changing the
// mark: node scripts/icons.mjs (needs Playwright's Chromium).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';

const dir = join(dirname(fileURLToPath(import.meta.url)), '../static/icons');
const jobs = [
	['icon.svg', 192, 'icon-192.png'],
	['icon.svg', 512, 'icon-512.png'],
	['icon.svg', 180, 'apple-touch-icon.png'],
	['maskable.svg', 512, 'maskable-512.png']
];

const browser = await chromium.launch();
const page = await browser.newPage();
for (const [svg, size, out] of jobs) {
	await page.setViewportSize({ width: size, height: size });
	const src = readFileSync(join(dir, svg), 'utf8');
	await page.setContent(
		`<style>html,body{margin:0}svg{display:block;width:${size}px;height:${size}px}</style>${src}`
	);
	await page.screenshot({ path: join(dir, out), omitBackground: false });
	console.log(`${out} ${size}x${size}`);
}
await browser.close();
