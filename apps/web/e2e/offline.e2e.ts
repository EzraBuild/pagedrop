import { readFileSync } from 'node:fs';
import { devices, expect, test } from '@playwright/test';
import { pagePhoto } from './fixtures';

test.skip(
	({ browserName }) => browserName !== 'chromium',
	'Installability is a Chrome check, and offline emulation with a service worker is most reliable in Chromium; the other engines run the rest of the suite.'
);

test('installable: Chrome reports no installability errors', async ({ page }) => {
	await page.goto('/app');
	await page.evaluate(async () => {
		await navigator.serviceWorker.ready;
	});
	const cdp = await page.context().newCDPSession(page);
	const { installabilityErrors } = await cdp.send('Page.getInstallabilityErrors');
	expect(installabilityErrors).toEqual([]);
	const { errors } = await cdp.send('Page.getAppManifest');
	expect(errors).toEqual([]);
});

test('works offline after the first visit: pages, editing and export; pairing says it needs the internet', async ({
	browser
}) => {
	test.setTimeout(180_000);
	const pcCtx = await browser.newContext({ viewport: { width: 1440, height: 1000 } });
	const pc = await pcCtx.newPage();
	const errors: string[] = [];
	pc.on('pageerror', (e) => errors.push(e.message));
	await pc.goto('/app');
	// Wait until the service worker controls this page.
	await pc.waitForFunction(() => navigator.serviceWorker.controller !== null, undefined, {
		timeout: 20_000
	});
	await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
	const url = await pc.getByTestId('phone-url').inputValue();

	const phoneCtx = await browser.newContext({ ...devices['Pixel 7'] });
	const phone = await phoneCtx.newPage();
	await phone.goto(url);
	await expect(phone.getByTestId('phone-status')).toContainText('Connected to your PC', {
		timeout: 20_000
	});
	await phone.getByTestId('library-input').setInputFiles([pagePhoto(3), pagePhoto(6)]);
	await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(2, {
		timeout: 60_000
	});
	// Use the text reader once online, so its engine is cached for offline use.
	const first = pc.waitForEvent('download', { timeout: 120_000 });
	await pc.getByTestId('export-pdf').click();
	await first;

	await pcCtx.setOffline(true);
	await phoneCtx.setOffline(true);
	await pc.reload();
	// Really offline: a file the service worker doesn't keep can't be fetched.
	expect(
		await pc.evaluate(() =>
			fetch('/_app/version.json', { cache: 'no-store' }).then(
				() => 'reached the network',
				() => 'offline'
			)
		)
	).toBe('offline');
	// The PC says plainly that pairing needs the internet, and the pages are still here.
	await expect(pc.getByTestId('host-status')).toHaveText('Offline', { timeout: 20_000 });
	await expect(pc.getByText('Pairing a phone needs the internet')).toBeVisible();
	await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(2);

	// Editing works offline: rotating runs the scan worker again.
	const size = () =>
		pc
			.getByRole('img', { name: 'Page 1', exact: true })
			.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);
	const [w, h] = await size();
	await pc.getByRole('button', { name: 'Rotate page 1' }).click();
	await expect.poll(size, { timeout: 30_000 }).toEqual([h, w]);

	// Export with searchable text works offline.
	const offline = pc.waitForEvent('download', { timeout: 120_000 });
	await pc.getByTestId('export-pdf').click();
	const pdf = await offline;
	expect(
		readFileSync(await pdf.path())
			.subarray(0, 5)
			.toString()
	).toBe('%PDF-');
	await expect(pc.getByText('with searchable text')).toBeVisible();

	// The phone page loads offline too and keeps photos for later.
	await phone.reload();
	await expect(phone.getByTestId('phone-status')).toContainText("You're offline", {
		timeout: 20_000
	});
	await expect(phone.getByText('Page 2')).toBeVisible();

	expect(errors).toEqual([]);
	await pcCtx.close();
	await phoneCtx.close();
});
