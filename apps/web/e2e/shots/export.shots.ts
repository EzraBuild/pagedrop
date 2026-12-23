/** The export panel, idle and while reading text (pnpm shots). */
import { join } from 'node:path';
import { devices, expect, test } from '@playwright/test';
import { pagePhoto } from '../fixtures';

const OUT = join(import.meta.dirname, '../../../../docs/screenshots');

for (const theme of ['dark', 'light'] as const) {
	test(`export panel · ${theme}`, async ({ browser }) => {
		test.setTimeout(180_000);
		const pcCtx = await browser.newContext({
			viewport: { width: 1440, height: 1100 },
			colorScheme: theme
		});
		const pc = await pcCtx.newPage();
		const errors: string[] = [];
		pc.on('pageerror', (e) => errors.push(e.message));
		await pc.goto('/app');
		await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
		const url = await pc.getByTestId('phone-url').inputValue();
		const phoneCtx = await browser.newContext({ ...devices['Pixel 7'] });
		const phone = await phoneCtx.newPage();
		await phone.goto(url);
		await expect(phone.getByTestId('phone-status')).toContainText('Connected to your PC', {
			timeout: 20_000
		});
		await phone.getByTestId('library-input').setInputFiles([3, 6, 20].map((i) => pagePhoto(i)));
		await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(3, {
			timeout: 90_000
		});
		for (const width of [1440, 1024, 390]) {
			await pc.setViewportSize({ width, height: 1100 });
			await pc
				.getByTestId('export')
				.screenshot({ path: join(OUT, `10-export-${theme}-${width}.png`) });
		}
		if (theme === 'dark') {
			await pc.setViewportSize({ width: 1440, height: 1100 });
			await pc.getByTestId('export-pdf').click();
			await expect(pc.getByText(/Reading text|Loading the text reader/)).toBeVisible();
			await pc.getByTestId('export').screenshot({ path: join(OUT, '10-export-progress-dark.png') });
			await pc.getByRole('button', { name: 'Cancel' }).click();
			await expect(pc.getByText('Export cancelled.')).toBeVisible({ timeout: 60_000 });
		}
		expect(errors).toEqual([]);
		await pcCtx.close();
		await phoneCtx.close();
	});
}
