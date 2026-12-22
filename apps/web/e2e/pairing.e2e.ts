import { type Page, expect, test } from '@playwright/test';
import { pcContext } from './helpers';

const PHONE = { viewport: { width: 390, height: 844 } };

/** Opens the PC page and returns the phone link from the "Can't scan?" box. */
async function openPc(pc: Page): Promise<string> {
	await pc.goto('/app');
	await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
	await expect(pc.getByRole('img', { name: /QR code/ })).toBeVisible();
	const url = await pc.getByTestId('phone-url').inputValue();
	expect(url).toMatch(/\/p#[A-Za-z0-9_-]{22}$/);
	return url;
}

function cleanConsole(page: Page): string[] {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	page.on('console', (m) => {
		if (m.type() === 'error') errors.push(m.text());
	});
	return errors;
}

test.describe('pairing', () => {
	test('pairs a phone through the QR link and hides the code from the address bar', async ({
		browser,
		browserName,
		baseURL
	}) => {
		test.skip(browserName === 'firefox', "Playwright's Firefox gathers no ICE candidates in CI.");
		const pcSide = await pcContext(browser, browserName, baseURL);
		const pc = await pcSide.context.newPage();
		const phone = await (await browser.newContext(PHONE)).newPage();
		const errors = [...cleanConsole(pc), ...cleanConsole(phone)];

		const url = await openPc(pc);
		await phone.goto(url);
		await expect(phone.getByTestId('phone-status')).toContainText('Connected to your PC', {
			timeout: 20_000
		});
		await expect(pc.getByTestId('host-status')).toContainText('Connected to');
		// The secret moved out of the address bar.
		expect(new URL(phone.url()).hash).toBe('');
		expect(errors).toEqual([]);
		await pcSide.close();
	});

	test('turns away a second phone', async ({ browser, browserName, baseURL }) => {
		const pcSide = await pcContext(browser, browserName, baseURL);
		const pc = await pcSide.context.newPage();
		const url = await openPc(pc);

		const first = await (await browser.newContext(PHONE)).newPage();
		await first.goto(url);
		// The PC accepts the first phone as soon as it says hello.
		await expect(pc.getByTestId('host-status')).not.toHaveText('Waiting for your phone', {
			timeout: 15_000
		});

		const second = await (await browser.newContext(PHONE)).newPage();
		await second.goto(url);
		await expect(second.getByTestId('phone-status')).toContainText(
			'This code belongs to another phone'
		);
		await expect(pc.getByRole('alert')).toContainText('turned away');
		await pcSide.close();
	});

	test('expires an unused code and shows a new one', async ({ page }) => {
		await page.clock.install();
		const first = await openPc(page);
		await expect(page.getByTestId('countdown')).toContainText('Code expires in 10:00');
		await page.clock.fastForward('10:05');
		await expect(page.getByText('This code expired.')).toBeVisible();
		await expect(page.getByTestId('host-status')).toHaveText('Code expired');

		await page.getByRole('button', { name: 'Show a new code' }).click();
		await expect(page.getByTestId('host-status')).toHaveText('Waiting for your phone');
		expect(await page.getByTestId('phone-url').inputValue()).not.toBe(first);
	});

	test('keeps the session when the PC tab is refreshed', async ({
		browser,
		browserName,
		baseURL
	}) => {
		test.skip(browserName === 'firefox', "Playwright's Firefox gathers no ICE candidates in CI.");
		const pcSide = await pcContext(browser, browserName, baseURL);
		const pc = await pcSide.context.newPage();
		const phone = await (await browser.newContext(PHONE)).newPage();
		await phone.goto(await openPc(pc));
		await expect(pc.getByTestId('host-status')).toContainText('Connected to', { timeout: 20_000 });

		await pc.reload();
		// Same session: no new QR code, and the phone comes back on its own.
		await expect(pc.getByTestId('host-status')).toContainText('Connected to', { timeout: 25_000 });
		await expect(phone.getByTestId('phone-status')).toContainText('Connected to your PC');
		await pcSide.close();
	});

	test('a phone link without its code says what to do', async ({ browser }) => {
		const phone = await (await browser.newContext(PHONE)).newPage();
		await phone.goto('/p');
		await expect(phone.getByTestId('phone-status')).toContainText('This link is incomplete');
	});

	test('an unsupported browser gets a clear message', async ({ page }) => {
		await page.addInitScript(() => {
			// @ts-expect-error -- simulate a browser without WebRTC
			delete window.RTCPeerConnection;
		});
		await page.goto('/app');
		await expect(page.getByRole('heading', { level: 1 })).toContainText(
			"This browser can't run Pagedrop"
		);
		await expect(page.getByText('Missing: WebRTC')).toBeVisible();
	});
});
