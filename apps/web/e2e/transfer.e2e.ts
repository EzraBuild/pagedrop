import { type Browser, type Page, devices, expect, test } from '@playwright/test';
import { pagePhoto } from './fixtures';
import { pcContext } from './helpers';

test.skip(
	({ browserName }) => browserName === 'firefox',
	"Playwright's Firefox gathers no ICE candidates in CI."
);

const READY = { timeout: 60_000 };

/** Pairs a phone with the PC and returns both pages, connected. */
async function pair(browser: Browser, browserName: string, baseURL: string | undefined) {
	const pcSide = await pcContext(browser, browserName, baseURL);
	const pc = await pcSide.context.newPage();
	await pc.goto('/app');
	await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
	const url = await pc.getByTestId('phone-url').inputValue();
	const phoneCtx = await browser.newContext({
		viewport: devices['Pixel 7'].viewport,
		hasTouch: true
	});
	await phoneCtx.addInitScript(() => localStorage.setItem('pagedrop:debug', '1'));
	const phone = await phoneCtx.newPage();
	await phone.goto(url);
	await expect(phone.getByTestId('phone-status')).toContainText('Connected to your PC', {
		timeout: 20_000
	});
	return { pc, phone, close: () => Promise.all([pcSide.close(), phoneCtx.close()]) };
}

const pcCards = (pc: Page) => pc.getByTestId('pc-page');
const readyCards = (pc: Page) => pc.locator('[data-testid="pc-page"][data-received="true"]');

test.describe('transfer', () => {
	test('a 12 MP photo shows on the PC in under 2 seconds, then arrives whole', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const photo = pagePhoto(0, { width: 4032, height: 3024 });
		const { pc, phone, close } = await pair(browser, browserName, baseURL);

		const t0 = Date.now();
		await phone.getByTestId('camera-input').setInputFiles(photo);
		await expect(pc.getByRole('img', { name: 'Page 1' })).toBeVisible({ timeout: 10_000 });
		const shownMs = Date.now() - t0;
		console.log(
			`[budget] ${browserName}: ${(photo.buffer.length / 1e6).toFixed(1)} MB photo shown on PC in ${shownMs} ms`
		);
		expect(shownMs).toBeLessThan(2000);

		await expect(readyCards(pc)).toHaveCount(1, READY);
		await expect(phone.getByTestId('page').first()).toContainText('On your PC');
		await close();
	});

	test('several pages arrive verified, in order, and survive a PC refresh', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const { pc, phone, close } = await pair(browser, browserName, baseURL);
		await phone.getByTestId('library-input').setInputFiles([0, 1, 2].map((i) => pagePhoto(i)));
		await expect(readyCards(pc)).toHaveCount(3, READY);
		await expect(pc.getByTestId('pc-page-count')).toHaveText('3 pages');
		await expect(phone.getByText('On your PC')).toHaveCount(3);

		await pc.reload();
		await expect(readyCards(pc)).toHaveCount(3, READY);
		await expect(pc.getByRole('img', { name: 'Page 3' })).toBeVisible();
		await close();
	});

	test('resumes when the link drops in the middle of a photo', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const big = [3, 4].map((i) => pagePhoto(i, { width: 3000, height: 2250 }));
		const { pc, phone, close } = await pair(browser, browserName, baseURL);
		type Debug = { __pagedrop: { dropAfter: (n: number) => void; drops: () => number } };
		// Cut the direct link once 100 KB of the first full photo went out.
		await phone.evaluate(() => (window as unknown as Debug).__pagedrop.dropAfter(100_000));
		await phone.getByTestId('library-input').setInputFiles(big);
		await expect(readyCards(pc)).toHaveCount(2, READY);
		await expect(phone.getByText('On your PC')).toHaveCount(2);
		expect(await phone.evaluate(() => (window as unknown as Debug).__pagedrop.drops())).toBe(1);
		await expect(pc.getByTestId('host-status')).toContainText('Connected to');
		await close();
	});

	test('a retake replaces the page in place; a delete removes it from the PC', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const { pc, phone, close } = await pair(browser, browserName, baseURL);
		await phone.getByTestId('library-input').setInputFiles([0, 1, 2].map((i) => pagePhoto(i)));
		await expect(readyCards(pc)).toHaveCount(3, READY);
		const before = await pc.getByRole('img', { name: 'Page 2' }).getAttribute('src');

		const chooser = phone.waitForEvent('filechooser');
		await phone.getByRole('button', { name: 'Retake page 2' }).click();
		await (await chooser).setFiles(pagePhoto(7));
		await expect(pc.getByRole('img', { name: 'Page 2' })).not.toHaveAttribute(
			'src',
			before!,
			READY
		);
		await expect(pcCards(pc)).toHaveCount(3);

		await phone.getByRole('button', { name: 'Delete page 1' }).click();
		await expect(pcCards(pc)).toHaveCount(2, READY);
		await close();
	});

	test('handles 30 pages', async ({ browser, browserName, baseURL }) => {
		test.setTimeout(180_000);
		const photos = Array.from({ length: 30 }, (_, i) => ({
			...pagePhoto(i, { width: 800, height: 600 }),
			name: `IMG_${2000 + i}.jpg`
		}));
		const { pc, phone, close } = await pair(browser, browserName, baseURL);
		await phone.getByTestId('library-input').setInputFiles(photos);
		await expect(phone.getByTestId('page-count')).toHaveText('30 pages', { timeout: 120_000 });
		await expect(readyCards(pc)).toHaveCount(30, { timeout: 120_000 });
		await close();
	});
});
