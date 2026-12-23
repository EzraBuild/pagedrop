/** The page editor: actions, undo bar, and a 30-page document (pnpm shots). */
import { join } from 'node:path';
import { devices, expect, test } from '@playwright/test';
import { pagePhoto } from '../fixtures';

const OUT = join(import.meta.dirname, '../../../../docs/screenshots');

for (const theme of ['dark', 'light'] as const) {
	test(`page editor · ${theme}`, async ({ browser }) => {
		test.setTimeout(240_000);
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
		const n = theme === 'dark' ? 30 : 6;
		const photos = Array.from({ length: n }, (_, i) => ({
			...pagePhoto(i, { width: 800, height: 600 }),
			name: `IMG_${3000 + i}.jpg`
		}));
		await phone.getByTestId('library-input').setInputFiles(photos);
		await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(n, {
			timeout: 200_000
		});
		await pc.getByRole('button', { name: 'Delete page 2', exact: true }).click();
		for (const width of [1440, 1024, 390]) {
			await pc.setViewportSize({ width, height: 900 });
			await pc.screenshot({ path: join(OUT, `09-editor-${theme}-${n}p-${width}.png`) });
		}
		await pc.getByRole('button', { name: 'Undo' }).click();
		expect(errors).toEqual([]);
		await pcCtx.close();
		await phoneCtx.close();
	});
}
