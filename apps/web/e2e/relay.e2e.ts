import { type Browser, type BrowserContext, devices, expect, test } from '@playwright/test';
import { pagePhoto } from './fixtures';
import { pcContext } from './helpers';

/** Make the direct link fail on this device (a test switch the app reads from localStorage). */
const noDirect = (ctx: BrowserContext) =>
	ctx.addInitScript(() => {
		localStorage.setItem('pagedrop:debug', '1');
		localStorage.setItem('pagedrop:no-direct', '1');
	});

async function pairWithoutDirectPath(
	browser: Browser,
	browserName: string,
	baseURL: string | undefined
) {
	const pcSide = await pcContext(browser, browserName, baseURL);
	await noDirect(pcSide.context);
	const pc = await pcSide.context.newPage();
	const errors: string[] = [];
	pc.on('pageerror', (e) => errors.push(e.message));
	await pc.goto('/app');
	await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
	const url = await pc.getByTestId('phone-url').inputValue();
	const phoneCtx = await browser.newContext({ ...devices['Pixel 7'] });
	await noDirect(phoneCtx);
	const phone = await phoneCtx.newPage();
	await phone.goto(url);
	// Both sides say so plainly and offer the two ways out.
	await expect(pc.getByTestId('host-status')).toHaveText('No direct connection', {
		timeout: 30_000
	});
	await expect(phone.getByTestId('phone-status')).toContainText("Can't reach your PC directly", {
		timeout: 10_000
	});
	await expect(pc.getByRole('button', { name: 'Try again' })).toBeVisible();
	await expect(phone.getByRole('button', { name: 'Try again' })).toBeVisible();
	// Nothing goes through the relay until someone chooses it.
	await expect(pc.getByTestId('mode-pill')).toHaveText('Direct · end-to-end encrypted');
	return { pcSide, pc, phoneCtx, phone, errors };
}

test('no direct path: the PC opts into the relay and pages arrive through it', async ({
	browser,
	browserName,
	baseURL
}) => {
	test.setTimeout(120_000);
	const { pcSide, pc, phoneCtx, phone, errors } = await pairWithoutDirectPath(
		browser,
		browserName,
		baseURL
	);

	await pc.getByRole('button', { name: 'Use the relay' }).click();
	await expect(pc.getByTestId('host-status')).toContainText('through the relay');
	await expect(phone.getByTestId('phone-status')).toContainText('through the relay');
	// The privacy copy follows the path the pages take.
	await expect(pc.getByTestId('mode-pill')).toHaveText('Relay · end-to-end encrypted');
	await expect(pc.getByTestId('privacy-note')).toContainText('through the Pagedrop relay');

	await phone
		.getByTestId('library-input')
		.setInputFiles([pagePhoto(3), pagePhoto(6), pagePhoto(20)]);
	await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(3, {
		timeout: 60_000
	});
	await expect(phone.getByText('On your PC')).toHaveCount(3);

	// The choice holds after a PC refresh: the session goes straight back to the relay.
	await pc.reload();
	await expect(pc.getByTestId('host-status')).toContainText('through the relay', {
		timeout: 20_000
	});
	await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(3);
	await phone.getByTestId('library-input').setInputFiles([pagePhoto(9)]);
	await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(4, {
		timeout: 60_000
	});
	expect(errors).toEqual([]);
	await pcSide.close();
	await phoneCtx.close();
});

test('no direct path: the phone can choose the relay too', async ({
	browser,
	browserName,
	baseURL
}) => {
	test.setTimeout(120_000);
	const { pcSide, pc, phoneCtx, phone } = await pairWithoutDirectPath(
		browser,
		browserName,
		baseURL
	);
	await phone.getByRole('button', { name: 'Use the relay' }).click();
	await expect(pc.getByTestId('host-status')).toContainText('through the relay');
	await phone.getByTestId('camera-input').setInputFiles(pagePhoto(4));
	await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(1, {
		timeout: 60_000
	});
	await pcSide.close();
	await phoneCtx.close();
});
