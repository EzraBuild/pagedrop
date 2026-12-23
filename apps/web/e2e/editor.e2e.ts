import { type Browser, type Page, devices, expect, test } from '@playwright/test';
import { pagePhoto } from './fixtures';
import { pcContext } from './helpers';

test.skip(
	({ browserName }) => browserName === 'firefox',
	"Playwright's Firefox gathers no ICE candidates in CI."
);

const SLOW = { timeout: 60_000 };
const cards = (pc: Page) => pc.getByTestId('pc-page');
const processed = (pc: Page) => pc.locator('[data-testid="pc-page"][data-processed="true"]');
const order = (pc: Page) =>
	cards(pc).evaluateAll((els) => els.map((e) => e.getAttribute('data-id')));

async function setup(browser: Browser, browserName: string, baseURL: string | undefined) {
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
	await phone.getByTestId('library-input').setInputFiles([3, 6, 20].map((i) => pagePhoto(i)));
	await expect(processed(pc)).toHaveCount(3, SLOW);
	return { pc, phone, close: () => Promise.all([pcSide.close(), phoneCtx.close()]) };
}

test.describe('page editor', () => {
	test('reorders with buttons and by dragging; the order survives a refresh', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const { pc, close } = await setup(browser, browserName, baseURL);
		const [a, b, c] = await order(pc);

		await pc.getByRole('button', { name: 'Move page 1 later' }).click();
		expect(await order(pc)).toEqual([b, a, c]);
		await expect(pc.getByRole('status').filter({ hasText: 'moved' })).toContainText(
			'Page 1 moved to position 2'
		);

		await cards(pc).nth(2).dragTo(cards(pc).nth(0));
		expect(await order(pc)).toEqual([c, b, a]);

		await pc.reload();
		await expect(processed(pc)).toHaveCount(3, SLOW);
		expect(await order(pc)).toEqual([c, b, a]);
		await close();
	});

	test('rotates a page a quarter turn', async ({ browser, browserName, baseURL }) => {
		const { pc, close } = await setup(browser, browserName, baseURL);
		const size = () =>
			pc
				.getByRole('img', { name: 'Page 1', exact: true })
				.evaluate((img: HTMLImageElement) => [img.naturalWidth, img.naturalHeight]);
		const [w, h] = await size();
		await pc.getByRole('button', { name: 'Rotate page 1' }).click();
		await expect.poll(size, SLOW).toEqual([h, w]);
		await close();
	});

	test('deletes with undo, and a deleted page goes from the phone too', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const { pc, phone, close } = await setup(browser, browserName, baseURL);
		const before = await order(pc);

		await pc.getByRole('button', { name: 'Delete page 2', exact: true }).click();
		await expect(cards(pc)).toHaveCount(2);
		await pc.getByRole('button', { name: 'Undo' }).click();
		await expect(cards(pc)).toHaveCount(3);
		expect(await order(pc)).toEqual(before);

		await pc.getByRole('button', { name: 'Delete page 2', exact: true }).click();
		await expect(cards(pc)).toHaveCount(2);
		// After the undo window the delete is final and reaches the phone.
		await expect(phone.getByTestId('page-count')).toHaveText('2 pages', { timeout: 15_000 });
		await expect(pc.getByRole('button', { name: 'Undo' })).toHaveCount(0);
		await close();
	});

	test('asks the phone to retake a page and replaces it in place', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const { pc, phone, close } = await setup(browser, browserName, baseURL);
		const before = await order(pc);

		await pc.getByRole('button', { name: 'Retake page 2 with the phone' }).click();
		await expect(cards(pc).nth(1)).toContainText('Retake asked');
		await expect(phone.getByRole('alert')).toContainText('Your PC asked you to retake page 2');

		const chooser = phone.waitForEvent('filechooser');
		await phone.getByRole('alert').getByRole('button', { name: 'Retake page 2' }).click();
		await (await chooser).setFiles(pagePhoto(9));
		await expect(processed(pc)).toHaveCount(3, SLOW);
		await expect.poll(async () => (await order(pc))[1], SLOW).not.toBe(before[1]);
		const after = await order(pc);
		expect([after[0], after[2]]).toEqual([before[0], before[2]]);
		await expect(cards(pc).nth(1)).not.toContainText('Retake asked');
		await close();
	});
});
