/** The same shadowed page in each scan look, for review (pnpm shots). */
import { join } from 'node:path';
import { devices, expect, test } from '@playwright/test';
import { pagePhoto } from '../fixtures';

const OUT = join(import.meta.dirname, '../../../../docs/screenshots');

test('scan looks before and after', async ({ browser }) => {
	const pcCtx = await browser.newContext({
		viewport: { width: 1440, height: 900 },
		colorScheme: 'dark'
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
	await phone
		.getByTestId('library-input')
		.setInputFiles([pagePhoto(7, { width: 1600, height: 1200 }), pagePhoto(9), pagePhoto(25)]);
	const done = pc.locator('[data-testid="pc-page"][data-processed="true"]');
	await expect(done).toHaveCount(3, { timeout: 90_000 });
	for (const [look, file] of [
		['Original', 'original'],
		['Colour', 'colour'],
		['Grayscale', 'gray'],
		['Black & white', 'bw']
	] as const) {
		const before = await pc.getByRole('img', { name: 'Page 1', exact: true }).getAttribute('src');
		await pc.getByText(look, { exact: true }).click();
		if (look !== 'Original') {
			await expect(pc.getByRole('img', { name: 'Page 1', exact: true })).not.toHaveAttribute(
				'src',
				before!,
				{ timeout: 60_000 }
			);
		}
		await expect(done).toHaveCount(3, { timeout: 90_000 });
		await pc.getByTestId('pc-pages').screenshot({ path: join(OUT, `08-look-${file}.png`) });
	}
	for (const width of [1440, 1024, 390]) {
		await pc.setViewportSize({ width, height: 900 });
		await pc.screenshot({ path: join(OUT, `08-pc-looks-dark-${width}.png`), fullPage: true });
	}
	expect(errors).toEqual([]);
	await pcCtx.close();
	await phoneCtx.close();
});
