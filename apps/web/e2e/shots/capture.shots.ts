/** Phone capture screens for review (pnpm shots), saved to docs/screenshots/. */
import { join } from 'node:path';
import { devices, expect, test } from '@playwright/test';
import { createSecret } from '@pagedrop/pairing';
import { pagePhoto } from '../fixtures';

const OUT = join(import.meta.dirname, '../../../../docs/screenshots');
/** New for each run: the signal server keeps rooms, and a room expires 6 hours after it opens. */
const SECRET = createSecret();

for (const theme of ['dark', 'light'] as const) {
	test(`phone capture · ${theme} · 390`, async ({ browser }) => {
		const ctx = await browser.newContext({ ...devices['Pixel 7'], colorScheme: theme });
		const page = await ctx.newPage();
		const errors: string[] = [];
		page.on('pageerror', (e) => errors.push(e.message));
		await page.goto(`/p#${SECRET}`);
		await expect(page.getByTestId('page-count')).toHaveText('0 pages');
		await page.screenshot({ path: join(OUT, `05-phone-empty-${theme}-390.png`) });
		await page
			.getByTestId('library-input')
			.setInputFiles([pagePhoto(0), pagePhoto(6), pagePhoto(16)]);
		await expect(page.getByTestId('page-count')).toHaveText('3 pages');
		await page.screenshot({ path: join(OUT, `05-phone-pages-${theme}-390.png`) });
		expect(errors).toEqual([]);
		await ctx.close();
	});
}
