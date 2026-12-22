import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import { pcContext } from './helpers';

type PhoneLab = { sent: { ok: boolean; size: number }[]; connectMs: number | null; path: string };
type PcLab = { received: { ok: boolean; size: number }[] };

test('pairs two browsers through the QR link and sends photos with matching checksums', async ({
	browser,
	browserName,
	baseURL
}) => {
	test.skip(
		browserName === 'firefox',
		"Playwright's Firefox build gathers no ICE candidates in CI (Linux and Windows runners; see Mozilla bug 2047344). Desktop Firefox is checked in the real-device run."
	);
	const pcSide = await pcContext(browser, browserName, baseURL);
	const pc = await pcSide.context.newPage();
	const phone = await (
		await browser.newContext({ viewport: { width: 390, height: 844 } })
	).newPage();
	const errors: string[] = [];
	for (const p of [pc, phone]) p.on('pageerror', (e) => errors.push(e.message));

	await pc.goto('/lab/transfer');
	await expect(pc.getByTestId('room-state')).toHaveText('open');
	const url = await pc.getByTestId('phone-url').textContent();
	expect(url).toMatch(/\/lab\/transfer\/phone#[A-Za-z0-9_-]{22}$/);

	await phone.goto(url!);
	try {
		await expect(phone.getByTestId('connected')).toBeVisible({ timeout: 20_000 });
	} catch (err) {
		// Print what each side saw so a failed direct connection can be diagnosed from CI logs.
		const ice = (p: typeof pc) =>
			p.evaluate(() => (window as unknown as { __lab?: { ice?: string[] } }).__lab?.ice ?? []);
		console.log('PC ICE log:', JSON.stringify(await ice(pc)));
		console.log('Phone ICE log:', JSON.stringify(await ice(phone)));
		throw err;
	}

	const files = [1, 2, 3].map((i) => ({
		name: `page-${i}.jpg`,
		mimeType: 'image/jpeg',
		buffer: randomBytes(1_000_000 + i * 12_345)
	}));
	await phone.getByTestId('files').setInputFiles(files);
	await expect(phone.getByTestId('total')).toBeVisible({ timeout: 30_000 });

	const phoneLab = await phone.evaluate(() => (window as unknown as { __lab: PhoneLab }).__lab);
	const pcLab = await pc.evaluate(() => (window as unknown as { __lab: PcLab }).__lab);
	expect(phoneLab.sent.map((f) => f.ok)).toEqual([true, true, true]);
	expect(pcLab.received.map((f) => f.size)).toEqual(files.map((f) => f.buffer.length));
	expect(pcLab.received.every((f) => f.ok)).toBe(true);
	expect(errors).toEqual([]);
	await pcSide.close();
});

test('phone link without a code explains what to do', async ({ page }) => {
	await page.goto('/lab/transfer/phone');
	await expect(page.getByText('This link is missing its code')).toBeVisible();
});
