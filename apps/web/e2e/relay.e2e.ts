import { type Browser, type BrowserContext, devices, expect, test } from '@playwright/test';
import { pagePhoto } from './fixtures';
import { pcContext } from './helpers';

/** Make the direct link fail on this device (a test switch the app reads from localStorage). */
const noDirect = (ctx: BrowserContext) =>
	ctx.addInitScript(() => {
		try {
			localStorage.setItem('pagedrop:debug', '1');
			localStorage.setItem('pagedrop:no-direct', '1');
		} catch {
			// about:blank and other opaque origins have no storage.
		}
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

test('through the relay, a drop in the middle of a photo resumes where it stopped', async ({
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
	await expect(phone.getByTestId('phone-status')).toContainText('through the relay');

	type Debug = { __pagedrop: { dropAfter: (n: number) => void; drops: () => number } };
	// Drop the phone's connection once 300 KB of the first full photo went through the relay.
	await phone.evaluate(() => (window as unknown as Debug).__pagedrop.dropAfter(300_000));
	await phone
		.getByTestId('library-input')
		.setInputFiles([3, 4].map((i) => pagePhoto(i, { width: 3000, height: 2250 })));
	await expect(pc.locator('[data-testid="pc-page"][data-received="true"]')).toHaveCount(2, {
		timeout: 60_000
	});
	await expect(phone.getByText('On your PC')).toHaveCount(2);
	expect(await phone.evaluate(() => (window as unknown as Debug).__pagedrop.drops())).toBe(1);
	// It went back to the relay on its own: the person chose it for this session.
	await expect(pc.getByTestId('host-status')).toContainText('through the relay');
	expect(errors).toEqual([]);
	await pcSide.close();
	await phoneCtx.close();
});

test('through the relay, the PC dropping mid-transfer recovers too', async ({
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
	await expect(phone.getByTestId('phone-status')).toContainText('through the relay');
	await phone
		.getByTestId('library-input')
		.setInputFiles([3, 4, 5].map((i) => pagePhoto(i, { width: 3000, height: 2250 })));
	// Once the first preview is on the PC, drop the PC's connection while full photos are on the way.
	await expect(pc.getByTestId('pc-page').first()).toBeVisible({ timeout: 30_000 });
	type PcDebug = { __pagedropPc: { drop: () => void } };
	await pc.evaluate(() => (window as unknown as PcDebug).__pagedropPc.drop());
	await expect(pc.locator('[data-testid="pc-page"][data-received="true"]')).toHaveCount(3, {
		timeout: 60_000
	});
	await expect(phone.getByText('On your PC')).toHaveCount(3);
	await expect(pc.getByTestId('host-status')).toContainText('through the relay');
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
