/** PC pages grid and phone send status for review (pnpm shots). */
import { join } from 'node:path';
import { devices, expect, test } from '@playwright/test';
import { pagePhoto } from '../fixtures';

const OUT = join(import.meta.dirname, '../../../../docs/screenshots');

for (const theme of ['dark', 'light'] as const) {
	test(`pages on the PC · ${theme}`, async ({ browser }) => {
		const pcCtx = await browser.newContext({
			viewport: { width: 1440, height: 900 },
			colorScheme: theme
		});
		const pc = await pcCtx.newPage();
		const errors: string[] = [];
		pc.on('pageerror', (e) => errors.push(e.message));
		await pc.goto('/app');
		await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
		const url = await pc.getByTestId('phone-url').inputValue();
		const phoneCtx = await browser.newContext({ ...devices['Pixel 7'], colorScheme: theme });
		const phone = await phoneCtx.newPage();
		phone.on('pageerror', (e) => errors.push(e.message));
		await phone.goto(url);
		await expect(phone.getByTestId('phone-status')).toContainText('Connected to your PC', {
			timeout: 20_000
		});
		await phone
			.getByTestId('library-input')
			.setInputFiles([0, 6, 12, 16, 20].map((i) => pagePhoto(i)));
		await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(5, {
			timeout: 60_000
		});
		for (const width of [1440, 1024, 390]) {
			await pc.setViewportSize({ width, height: 900 });
			await pc.screenshot({ path: join(OUT, `06-pc-pages-${theme}-${width}.png`), fullPage: true });
		}
		await phone.screenshot({ path: join(OUT, `06-phone-sent-${theme}-390.png`) });
		expect(errors).toEqual([]);
		await pcCtx.close();
		await phoneCtx.close();
	});
}
