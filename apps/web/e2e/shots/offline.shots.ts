/** The PC offline after a first visit: pairing says it needs the internet (pnpm shots). */
import { join } from 'node:path';
import { expect, test } from '@playwright/test';

const OUT = join(import.meta.dirname, '../../../../docs/screenshots');

for (const theme of ['dark', 'light'] as const) {
	test(`offline · ${theme}`, async ({ browser }) => {
		const ctx = await browser.newContext({
			viewport: { width: 1440, height: 900 },
			colorScheme: theme
		});
		const pc = await ctx.newPage();
		await pc.goto('/app');
		await pc.waitForFunction(() => navigator.serviceWorker.controller !== null);
		await ctx.setOffline(true);
		await pc.reload();
		await expect(pc.getByText('Pairing a phone needs the internet')).toBeVisible({
			timeout: 20_000
		});
		for (const width of [1440, 1024, 390]) {
			await pc.setViewportSize({ width, height: 900 });
			await pc.screenshot({ path: join(OUT, `12-offline-${theme}-${width}.png`) });
		}
		await ctx.close();
	});
}
