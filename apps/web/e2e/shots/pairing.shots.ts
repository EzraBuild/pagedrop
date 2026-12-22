/**
 * Screenshots for review (pnpm shots): the pairing screens at 1440, 1024 and
 * 390 px in both themes, with a clean console. Saved to docs/screenshots/.
 */
import { join } from 'node:path';
import { type Page, devices, expect, test } from '@playwright/test';

const OUT = join(import.meta.dirname, '../../../../docs/screenshots');
const WIDTHS = [1440, 1024, 390] as const;

function watchConsole(page: Page): string[] {
	const errors: string[] = [];
	page.on('pageerror', (e) => errors.push(e.message));
	page.on('console', (m) => {
		if (m.type() === 'error') errors.push(m.text());
	});
	return errors;
}

for (const theme of ['dark', 'light'] as const) {
	for (const width of WIDTHS) {
		test(`PC waiting · ${theme} · ${width}`, async ({ browser }) => {
			const ctx = await browser.newContext({ viewport: { width, height: 900 } });
			await ctx.addInitScript((t) => localStorage.setItem('pagedrop:theme', t), theme);
			const page = await ctx.newPage();
			const errors = watchConsole(page);
			await page.goto('/app');
			await expect(page.getByTestId('host-status')).toHaveText('Waiting for your phone');
			await page.screenshot({
				path: join(OUT, `04-pc-waiting-${theme}-${width}.png`),
				fullPage: true
			});
			expect(errors).toEqual([]);
			await ctx.close();
		});
	}
}

test('PC and phone connected · dark', async ({ browser }) => {
	const pcCtx = await browser.newContext({
		viewport: { width: 1440, height: 900 },
		colorScheme: 'dark'
	});
	const pc = await pcCtx.newPage();
	const errors = watchConsole(pc);
	await pc.goto('/app');
	await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
	const url = await pc.getByTestId('phone-url').inputValue();
	const phoneCtx = await browser.newContext({
		...devices['Pixel 7'],
		colorScheme: 'dark'
	});
	const phone = await phoneCtx.newPage();
	errors.push(...watchConsole(phone));
	await phone.goto(url);
	await expect(phone.getByTestId('phone-status')).toContainText('Connected to your PC', {
		timeout: 20_000
	});
	await expect(pc.getByTestId('host-status')).toContainText('Connected to');
	await pc.screenshot({ path: join(OUT, '04-pc-connected-dark-1440.png'), fullPage: true });
	await phone.screenshot({ path: join(OUT, '04-phone-connected-dark-390.png') });
	expect(errors).toEqual([]);
	await pcCtx.close();
	await phoneCtx.close();
});

test('PC code expired · dark · 1024', async ({ browser }) => {
	const ctx = await browser.newContext({
		viewport: { width: 1024, height: 800 },
		colorScheme: 'dark'
	});
	const page = await ctx.newPage();
	await page.clock.install();
	await page.goto('/app');
	await expect(page.getByTestId('host-status')).toHaveText('Waiting for your phone');
	await page.clock.fastForward('10:05');
	await expect(page.getByText('This code expired.')).toBeVisible();
	await page.screenshot({ path: join(OUT, '04-pc-expired-dark-1024.png'), fullPage: true });
	await ctx.close();
});

test('phone without a code · 390', async ({ browser }) => {
	const ctx = await browser.newContext({ ...devices['Pixel 7'], colorScheme: 'dark' });
	const page = await ctx.newPage();
	await page.goto('/p');
	await expect(page.getByTestId('phone-status')).toContainText('This link is incomplete');
	await page.screenshot({ path: join(OUT, '04-phone-invalid-dark-390.png') });
	await ctx.close();
});
