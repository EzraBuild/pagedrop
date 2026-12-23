import { type Page, devices, expect, test } from '@playwright/test';
import { pagePhoto } from './fixtures';
import { pcContext } from './helpers';

test.skip(
	({ browserName }) => browserName === 'firefox',
	"Playwright's Firefox gathers no ICE candidates in CI."
);

const SLOW = { timeout: 60_000 };
const processed = (pc: Page) => pc.locator('[data-testid="pc-page"][data-processed="true"]');

/** Pixel statistics of a page thumbnail, read through a canvas. */
function thumbStats(pc: Page, name: string) {
	return pc.getByRole('img', { name, exact: true }).evaluate(async (el) => {
		const img = el as HTMLImageElement;
		await img.decode();
		const c = document.createElement('canvas');
		c.width = img.naturalWidth;
		c.height = img.naturalHeight;
		const ctx = c.getContext('2d')!;
		ctx.drawImage(img, 0, 0);
		const d = ctx.getImageData(0, 0, c.width, c.height).data;
		let extremes = 0;
		let neutral = 0;
		let n = 0;
		for (let i = 0; i < d.length; i += 4 * 7) {
			const [r, g, b] = [d[i]!, d[i + 1]!, d[i + 2]!];
			const v = (r + g + b) / 3;
			if (v < 40 || v > 215) extremes++;
			if (Math.max(r, g, b) - Math.min(r, g, b) <= 8) neutral++;
			n++;
		}
		return { extremes: extremes / n, neutral: neutral / n };
	});
}

test('switching the look re-processes every page and is remembered', async ({
	browser,
	browserName,
	baseURL
}) => {
	const pcSide = await pcContext(browser, browserName, baseURL);
	const pc = await pcSide.context.newPage();
	await pc.goto('/app');
	await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
	const url = await pc.getByTestId('phone-url').inputValue();
	const phoneCtx = await browser.newContext({ viewport: devices['Pixel 7'].viewport });
	const phone = await phoneCtx.newPage();
	await phone.goto(url);
	await expect(phone.getByTestId('phone-status')).toContainText('Connected to your PC', {
		timeout: 20_000
	});
	// Photos with a hard shadow and uneven light.
	await phone.getByTestId('library-input').setInputFiles([pagePhoto(6), pagePhoto(7)]);
	await expect(processed(pc)).toHaveCount(2, SLOW);
	await expect(pc.getByRole('radio', { name: 'Colour' })).toBeChecked();

	const colourSrc = await pc.getByRole('img', { name: 'Page 1', exact: true }).getAttribute('src');
	await pc.getByText('Black & white', { exact: true }).click();
	await expect(pc.getByRole('img', { name: 'Page 1', exact: true })).not.toHaveAttribute(
		'src',
		colourSrc!,
		SLOW
	);
	await expect(processed(pc)).toHaveCount(2, SLOW);
	for (const name of ['Page 1', 'Page 2']) {
		expect((await thumbStats(pc, name)).extremes, name).toBeGreaterThan(0.9);
	}

	await pc.getByText('Grayscale', { exact: true }).click();
	await expect(pc.getByRole('radio', { name: 'Grayscale' })).toBeChecked();
	await expect(processed(pc)).toHaveCount(2, SLOW);
	await expect
		.poll(async () => (await thumbStats(pc, 'Page 1')).neutral, SLOW)
		.toBeGreaterThan(0.97);

	await pc.reload();
	await expect(processed(pc)).toHaveCount(2, SLOW);
	await expect(pc.getByRole('radio', { name: 'Grayscale' })).toBeChecked();
	await pcSide.close();
	await phoneCtx.close();
});
