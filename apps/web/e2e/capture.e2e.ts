import { type Page, devices, expect, test } from '@playwright/test';
import { createSecret } from '@pagedrop/pairing';
import { pagePhoto, pngPhoto } from './fixtures';

// A well-formed code with no PC behind it: the phone can capture before the PC is reachable.
// New for each run: the signal server keeps rooms, and a room expires 6 hours after it opens.
const SECRET = createSecret();

test.use({ viewport: devices['Pixel 7'].viewport, hasTouch: true });

async function openPhone(page: Page) {
	await page.goto(`/p#${SECRET}`);
	await expect(page.getByTestId('page-count')).toHaveText('0 pages', { timeout: 20_000 });
}

const thumbs = (page: Page) => page.getByTestId('page').locator('img');

test.describe('phone capture', () => {
	test('takes several photos and counts them', async ({ page }) => {
		await openPhone(page);
		await expect(page.getByText('No pages yet.')).toBeVisible();
		for (const i of [0, 1, 2]) {
			await page.getByTestId('camera-input').setInputFiles(pagePhoto(i));
			await expect(page.getByTestId('page-count')).toHaveText(`${i + 1} ${i ? 'pages' : 'page'}`, {
				timeout: 20_000
			});
		}
		await expect(page.getByTestId('page')).toHaveCount(3);
		await expect(page.getByRole('img', { name: 'Page 3' })).toBeVisible();
		await expect(page.getByTestId('page').first()).toContainText('Waiting to send');
	});

	test('adds several photos from the library at once', async ({ page }) => {
		await openPhone(page);
		await page.getByTestId('library-input').setInputFiles([pagePhoto(3), pagePhoto(4)]);
		await expect(page.getByTestId('page-count')).toHaveText('2 pages', { timeout: 20_000 });
	});

	test('retakes and deletes pages', async ({ page }) => {
		await openPhone(page);
		await page
			.getByTestId('library-input')
			.setInputFiles([pagePhoto(0), pagePhoto(1), pagePhoto(2)]);
		await expect(page.getByTestId('page-count')).toHaveText('3 pages', { timeout: 20_000 });

		const before = await thumbs(page).nth(1).getAttribute('src');
		const chooser = page.waitForEvent('filechooser');
		await page.getByRole('button', { name: 'Retake page 2' }).click();
		await (await chooser).setFiles(pagePhoto(6));
		await expect(thumbs(page).nth(1)).not.toHaveAttribute('src', before!);
		await expect(page.getByTestId('page-count')).toHaveText('3 pages', { timeout: 20_000 });

		await page.getByRole('button', { name: 'Delete page 1' }).click();
		await expect(page.getByTestId('page-count')).toHaveText('2 pages', { timeout: 20_000 });
	});

	test('keeps pages when the phone page is reloaded', async ({ page }) => {
		await openPhone(page);
		await page.getByTestId('library-input').setInputFiles([pagePhoto(0), pagePhoto(1)]);
		await expect(page.getByTestId('page-count')).toHaveText('2 pages', { timeout: 20_000 });
		await page.reload();
		await expect(page.getByTestId('page-count')).toHaveText('2 pages', { timeout: 20_000 });
		await expect(page.getByRole('img', { name: 'Page 2' })).toBeVisible();
	});

	test('converts other image formats and refuses non-images', async ({ page }) => {
		await openPhone(page);
		await page.getByTestId('library-input').setInputFiles(pngPhoto());
		await expect(page.getByTestId('page-count')).toHaveText('1 page');
		await page.getByTestId('library-input').setInputFiles({
			name: 'notes.txt',
			mimeType: 'text/plain',
			buffer: Buffer.from('not a photo')
		});
		await expect(page.getByRole('alert')).toContainText("isn't a photo");
		await expect(page.getByTestId('page-count')).toHaveText('1 page');
	});
});
