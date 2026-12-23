import { type Browser, type Page, devices, expect, test } from '@playwright/test';
import { type TestPhoto, pagePhoto } from './fixtures';
import { pcContext } from './helpers';

test.skip(
	({ browserName }) => browserName === 'firefox',
	"Playwright's Firefox gathers no ICE candidates in CI."
);

const SLOW = { timeout: 60_000 };

async function sendPhotos(
	browser: Browser,
	browserName: string,
	baseURL: string | undefined,
	photos: TestPhoto[]
) {
	const pcSide = await pcContext(browser, browserName, baseURL);
	const pc = await pcSide.context.newPage();
	await pc.goto('/app');
	await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
	const url = await pc.getByTestId('phone-url').inputValue();
	const phoneCtx = await browser.newContext({
		viewport: devices['Pixel 7'].viewport,
		hasTouch: true
	});
	const phone = await phoneCtx.newPage();
	await phone.goto(url);
	await expect(phone.getByTestId('phone-status')).toContainText('Connected to your PC', {
		timeout: 20_000
	});
	await phone.getByTestId('library-input').setInputFiles(photos);
	await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(
		photos.length,
		SLOW
	);
	return { pc, close: () => Promise.all([pcSide.close(), phoneCtx.close()]) };
}

async function handles(pc: Page) {
	return Promise.all(
		[0, 1, 2, 3].map(async (i) => {
			const h = pc.getByTestId(`corner-${i}`);
			return {
				x: Number(await h.getAttribute('data-x')),
				y: Number(await h.getAttribute('data-y'))
			};
		})
	);
}

test.describe('straightening', () => {
	test('finds the page corners within 2% of the truth', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const photos = [3, 6, 16, 20, 30].map((i) => pagePhoto(i));
		const { pc, close } = await sendPhotos(browser, browserName, baseURL, photos);
		for (const [n, photo] of photos.entries()) {
			await pc.getByRole('button', { name: `Adjust corners of page ${n + 1}` }).click();
			const found = await handles(pc);
			const truth = photo.quad!;
			const diag = Math.hypot(truth[2]!.x - truth[0]!.x, truth[2]!.y - truth[0]!.y);
			const worst = Math.max(
				...found.map((p, i) => Math.hypot(p.x - truth[i]!.x, p.y - truth[i]!.y))
			);
			expect(worst / diag, `page ${n + 1}`).toBeLessThan(0.02);
			await pc.getByRole('button', { name: 'Cancel' }).click();
			await expect(pc.getByTestId('corner-editor')).toBeHidden();
		}
		await close();
	});

	test('the corner editor works with the keyboard and re-straightens on Apply', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const { pc, close } = await sendPhotos(browser, browserName, baseURL, [pagePhoto(1)]);
		const thumb = pc.getByRole('img', { name: 'Page 1' });
		const before = await thumb.getAttribute('src');

		await pc.getByRole('button', { name: 'Adjust corners of page 1' }).click();
		const start = await handles(pc);
		const tl = pc.getByRole('button', { name: 'Top-left corner' });
		await expect(tl).toBeFocused();
		await tl.press('Shift+ArrowRight');
		await tl.press('Shift+ArrowDown');
		const moved = await handles(pc);
		expect(moved[0]!.x).toBeGreaterThan(start[0]!.x);
		expect(moved[0]!.y).toBeGreaterThan(start[0]!.y);

		// Cancel leaves the page alone.
		await pc.getByRole('button', { name: 'Cancel' }).click();
		await pc.getByRole('button', { name: 'Adjust corners of page 1' }).click();
		expect(await handles(pc)).toEqual(start);

		// Whole photo, then Reset, then a real change applied.
		await pc.getByRole('button', { name: 'Whole photo' }).click();
		expect((await handles(pc))[0]).toEqual({ x: 0, y: 0 });
		await pc.getByRole('button', { name: 'Reset to detected' }).click();
		expect(await handles(pc)).toEqual(start);
		await pc.getByRole('button', { name: 'Top-left corner' }).press('Shift+ArrowRight');
		await pc.getByRole('button', { name: 'Apply' }).click();
		await expect(pc.getByTestId('corner-editor')).toBeHidden();
		await expect(thumb).not.toHaveAttribute('src', before!, SLOW);
		await close();
	});

	test('straightened pages and adjusted corners survive a PC refresh', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const { pc, close } = await sendPhotos(browser, browserName, baseURL, [
			pagePhoto(3),
			pagePhoto(6)
		]);
		await pc.getByRole('button', { name: 'Adjust corners of page 1' }).click();
		await pc.getByRole('button', { name: 'Top-left corner' }).press('Shift+ArrowDown');
		const adjusted = await handles(pc);
		await pc.getByRole('button', { name: 'Apply' }).click();
		await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(2, SLOW);
		await expect(pc.getByText('blocks storage')).toHaveCount(0);

		await pc.reload();
		await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(2, SLOW);
		await pc.getByRole('button', { name: 'Adjust corners of page 1' }).click();
		expect(await handles(pc)).toEqual(adjusted);
		await expect(pc.getByText('blocks storage')).toHaveCount(0);
		await close();
	});

	test('a 12 MP photo is straightened within budget', async ({ browser, browserName, baseURL }) => {
		const { pc, close } = await sendPhotos(browser, browserName, baseURL, [
			pagePhoto(2, { width: 4032, height: 3024 })
		]);
		const ms = Number(await pc.getByTestId('pc-page').first().getAttribute('data-process-ms'));
		console.log(`[budget] ${browserName}: 12 MP page found and straightened in ${ms} ms`);
		expect(ms).toBeGreaterThan(0);
		// The budget is 1.5 s on a mid-range laptop; CI runners and this dev machine are slower.
		expect(ms).toBeLessThan(6000);
		await close();
	});
});
