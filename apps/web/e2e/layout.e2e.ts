import { type Page, devices, expect, test } from '@playwright/test';
import { pagePhoto } from './fixtures';
import { pcContext } from './helpers';

const WIDTHS = [1440, 1024, 390];

/** How far the page scrolls sideways at each width (0 means it doesn't). */
async function sideways(page: Page): Promise<number[]> {
	const out: number[] = [];
	for (const width of WIDTHS) {
		await page.setViewportSize({ width, height: 900 });
		out.push(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth));
	}
	return out;
}

test.describe("the PC page doesn't scroll sideways", () => {
	test('before any page arrives', async ({ page }) => {
		await page.goto('/app');
		await expect(page.getByTestId('host-status')).toHaveText('Waiting for your phone');
		expect(await sideways(page)).toEqual([0, 0, 0]);
	});

	test('with pages', async ({ browser, browserName, baseURL }) => {
		test.skip(browserName === 'firefox', "Playwright's Firefox gathers no ICE candidates in CI.");
		const pcSide = await pcContext(browser, browserName, baseURL);
		const pc = await pcSide.context.newPage();
		await pc.goto('/app');
		await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
		const phoneCtx = await browser.newContext({ viewport: devices['Pixel 7'].viewport });
		const phone = await phoneCtx.newPage();
		await phone.goto(await pc.getByTestId('phone-url').inputValue());
		await phone.getByTestId('library-input').setInputFiles([pagePhoto(3), pagePhoto(6)]);
		await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(2, {
			timeout: 60_000
		});
		expect(await sideways(pc)).toEqual([0, 0, 0]);
		await Promise.all([pcSide.close(), phoneCtx.close()]);
	});
});
