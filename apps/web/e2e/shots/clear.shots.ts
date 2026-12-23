/** Clearing pages: the control, the undo bar, and the phone after the session ends (pnpm shots). */
import { join } from 'node:path';
import { devices, expect, test } from '@playwright/test';
import { pagePhoto } from '../fixtures';

const OUT = join(import.meta.dirname, '../../../../docs/screenshots');

for (const theme of ['dark', 'light'] as const) {
	test(`clear · ${theme}`, async ({ browser }) => {
		test.setTimeout(120_000);
		const pcCtx = await browser.newContext({
			viewport: { width: 1440, height: 1000 },
			colorScheme: theme
		});
		const pc = await pcCtx.newPage();
		const errors: string[] = [];
		pc.on('pageerror', (e) => errors.push(e.message));
		pc.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
		await pc.goto('/app');
		await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
		const url = await pc.getByTestId('phone-url').inputValue();
		const phoneCtx = await browser.newContext({ ...devices['Pixel 7'], colorScheme: theme });
		const phone = await phoneCtx.newPage();
		phone.on('pageerror', (e) => errors.push(e.message));
		phone.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
		await phone.goto(url);
		await expect(phone.getByTestId('phone-status')).toContainText('Connected', { timeout: 20_000 });
		await phone.getByTestId('library-input').setInputFiles([pagePhoto(3), pagePhoto(6)]);
		await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(2, {
			timeout: 60_000
		});

		for (const width of [1440, 1024, 390]) {
			await pc.setViewportSize({ width, height: 1000 });
			expect(await pc.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(
				width
			);
			await pc
				.getByTestId('export')
				.screenshot({ path: join(OUT, `32-export-clear-${theme}-${width}.png`) });
		}

		// The phone after the PC ends the session.
		await pc.getByRole('button', { name: 'Disconnect phone' }).click();
		await expect(phone.getByTestId('phone-cleared')).toBeVisible();
		await phone.screenshot({ path: join(OUT, `32-phone-cleared-${theme}.png`) });

		// The PC right after "Clear all pages": empty, with undo.
		for (const width of [1440, 1024, 390]) {
			await pc.setViewportSize({ width, height: 1000 });
			if (width !== 1440) {
				await pc.getByRole('button', { name: 'Undo' }).click();
				await expect(pc.getByTestId('pc-page')).toHaveCount(2);
			}
			await pc.getByTestId('clear-all').click();
			await expect(pc.getByRole('button', { name: 'Undo' })).toBeVisible();
			await pc.evaluate(() => window.scrollTo(0, 0));
			await pc.screenshot({ path: join(OUT, `32-cleared-${theme}-${width}.png`) });
		}
		expect(errors).toEqual([]);
		await pcCtx.close();
		await phoneCtx.close();
	});
}
