/** The landing page at 1440, 1024 and 390 px, both themes, with a clean console (pnpm shots). */
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const OUT = join(import.meta.dirname, '../../../../docs/screenshots');

for (const theme of ['dark', 'light'] as const) {
	test(`landing page · ${theme}`, async ({ browser }) => {
		const ctx = await browser.newContext({ colorScheme: theme });
		const page = await ctx.newPage();
		const problems: string[] = [];
		page.on('pageerror', (e) => problems.push(e.message));
		page.on('console', (m) => {
			if (m.type() === 'error' || m.type() === 'warning') problems.push(`${m.type()}: ${m.text()}`);
		});
		page.on('requestfailed', (r) => problems.push(`failed: ${r.url()}`));
		page.on('response', (r) => {
			if (r.status() >= 400) problems.push(`${r.status()}: ${r.url()}`);
		});
		for (const width of [1440, 1024, 390]) {
			await page.setViewportSize({ width, height: 900 });
			await page.goto('/');
			await expect(page.getByRole('heading', { level: 1 })).toContainText('Scan with your phone');
			// Scroll through so every lazy image loads before the full-page shot.
			await page.evaluate(async () => {
				for (let y = 0; y < document.body.scrollHeight; y += 600) {
					window.scrollTo(0, y);
					await new Promise((r) => setTimeout(r, 60));
				}
				window.scrollTo(0, 0);
			});
			await page.waitForFunction(() =>
				[...document.images].every((img) => img.complete && img.naturalWidth > 0)
			);
			// Nothing sticks out sideways.
			expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
				width
			);
			await page.screenshot({ path: join(OUT, `14-home-${theme}-${width}.png`), fullPage: true });
		}
		expect(problems).toEqual([]);
		await ctx.close();
	});
}
