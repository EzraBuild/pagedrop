/**
 * The landing page's pictures, taken from the real app (pnpm shots):
 * the PC with straightened pages, the phone, and one page before and after.
 * Written to static/landing as WebP.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Page, devices, expect, test } from '@playwright/test';
import { pagePhoto, textPagePhoto } from '../fixtures';

const OUT = join(import.meta.dirname, '../../static/landing');

/** Re-encodes a PNG or JPEG as WebP at the given width, in the browser. */
async function webp(page: Page, image: Buffer, width: number, quality = 0.82): Promise<Buffer> {
	const b64 = await page.evaluate(
		async ({ src, width, quality }) => {
			const img = new Image();
			img.src = src;
			await img.decode();
			const height = Math.round((img.naturalHeight * width) / img.naturalWidth);
			const canvas = document.createElement('canvas');
			canvas.width = width;
			canvas.height = height;
			const ctx = canvas.getContext('2d')!;
			ctx.imageSmoothingQuality = 'high';
			ctx.drawImage(img, 0, 0, width, height);
			return canvas.toDataURL('image/webp', quality).split(',')[1]!;
		},
		{ src: `data:image/png;base64,${image.toString('base64')}`, width, quality }
	);
	return Buffer.from(b64, 'base64');
}

test('landing page pictures', async ({ browser }) => {
	test.setTimeout(240_000);
	mkdirSync(OUT, { recursive: true });
	// English only: no Amharic writing on the site.
	const text = await textPagePhoto(browser, { amharic: false });

	const pcCtx = await browser.newContext({
		viewport: { width: 1440, height: 900 },
		deviceScaleFactor: 2,
		colorScheme: 'dark'
	});
	const pc = await pcCtx.newPage();
	await pc.goto('/app');
	await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
	const url = await pc.getByTestId('phone-url').inputValue();
	const phoneCtx = await browser.newContext({ ...devices['Pixel 7'], colorScheme: 'dark' });
	const phone = await phoneCtx.newPage();
	await phone.goto(url);
	await expect(phone.getByTestId('phone-status')).toContainText('Connected to your PC', {
		timeout: 20_000
	});
	await phone
		.getByTestId('library-input')
		.setInputFiles([text, pagePhoto(3), pagePhoto(6), pagePhoto(9), pagePhoto(20), pagePhoto(25)]);
	await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(6, {
		timeout: 90_000
	});
	await expect(phone.getByText('On your PC')).toHaveCount(6);
	await pc.mouse.move(0, 0);

	writeFileSync(join(OUT, 'pc.webp'), await webp(pc, await pc.screenshot(), 1600));
	writeFileSync(join(OUT, 'phone.webp'), await webp(pc, await phone.screenshot(), 540, 0.85));

	// One page before and after: the photo as taken, and the page as it goes into the PDF.
	writeFileSync(join(OUT, 'before.webp'), await webp(pc, text.buffer, 800));
	const download = pc.waitForEvent('download');
	await pc.getByRole('button', { name: 'JPG', exact: true }).click();
	const { readFileSync } = await import('node:fs');
	const after = readFileSync(await (await download).path());
	writeFileSync(join(OUT, 'after.webp'), await webp(pc, after, 566));

	await pcCtx.close();
	await phoneCtx.close();
});
