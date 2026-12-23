/** Straightened pages and the corner editor, for review (pnpm shots). */
import { join } from 'node:path';
import { devices, expect, test } from '@playwright/test';
import { pagePhoto } from '../fixtures';

const OUT = join(import.meta.dirname, '../../../../docs/screenshots');

for (const theme of ['dark', 'light'] as const) {
	test(`straightened pages and corner editor · ${theme}`, async ({ browser }) => {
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
		await phone.goto(url);
		await expect(phone.getByTestId('phone-status')).toContainText('Connected to your PC', {
			timeout: 20_000
		});
		await phone
			.getByTestId('library-input')
			.setInputFiles([3, 6, 16, 20, 30].map((i) => pagePhoto(i)));
		await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(5, {
			timeout: 90_000
		});
		await pc.screenshot({
			path: join(OUT, `07-pc-straightened-${theme}-1440.png`),
			fullPage: true
		});
		await pc.getByRole('button', { name: 'Adjust corners of page 2' }).click();
		await pc.getByRole('button', { name: 'Top-left corner' }).press('Shift+ArrowRight');
		for (const width of [1440, 1024, 390]) {
			await pc.setViewportSize({ width, height: width === 390 ? 844 : 900 });
			await pc.screenshot({ path: join(OUT, `07-corner-editor-${theme}-${width}.png`) });
		}
		expect(errors).toEqual([]);
		await pcCtx.close();
		await phoneCtx.close();
	});
}
