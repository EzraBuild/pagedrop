/** No direct path: the two choices, and connected through the relay (pnpm shots). */
import { join } from 'node:path';
import { type BrowserContext, devices, expect, test } from '@playwright/test';
import { pagePhoto } from '../fixtures';

const OUT = join(import.meta.dirname, '../../../../docs/screenshots');
const noDirect = (ctx: BrowserContext) =>
	ctx.addInitScript(() => {
		localStorage.setItem('pagedrop:debug', '1');
		localStorage.setItem('pagedrop:no-direct', '1');
	});

for (const theme of ['dark', 'light'] as const) {
	test(`relay · ${theme}`, async ({ browser }) => {
		test.setTimeout(120_000);
		const pcCtx = await browser.newContext({
			viewport: { width: 1440, height: 1000 },
			colorScheme: theme
		});
		await noDirect(pcCtx);
		const pc = await pcCtx.newPage();
		const errors: string[] = [];
		pc.on('pageerror', (e) => errors.push(e.message));
		pc.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
		await pc.goto('/app');
		await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
		const url = await pc.getByTestId('phone-url').inputValue();
		const phoneCtx = await browser.newContext({ ...devices['Pixel 7'], colorScheme: theme });
		await noDirect(phoneCtx);
		const phone = await phoneCtx.newPage();
		await phone.goto(url);
		await expect(pc.getByTestId('host-status')).toHaveText('No direct connection', {
			timeout: 30_000
		});
		await expect(phone.getByTestId('phone-status')).toContainText("Can't reach your PC directly");
		for (const width of [1440, 1024, 390]) {
			await pc.setViewportSize({ width, height: 1000 });
			await pc.screenshot({ path: join(OUT, `11-no-direct-${theme}-${width}.png`) });
		}
		await phone.screenshot({ path: join(OUT, `11-no-direct-phone-${theme}.png`) });

		await pc.setViewportSize({ width: 1440, height: 1000 });
		await pc.getByRole('button', { name: 'Use the relay' }).click();
		await expect(phone.getByTestId('phone-status')).toContainText('through the relay');
		await phone.getByTestId('library-input').setInputFiles([pagePhoto(3), pagePhoto(6)]);
		await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(2, {
			timeout: 60_000
		});
		await pc.screenshot({ path: join(OUT, `11-relay-${theme}-1440.png`) });
		await phone.screenshot({ path: join(OUT, `11-relay-phone-${theme}.png`) });
		expect(errors).toEqual([]);
		await pcCtx.close();
		await phoneCtx.close();
	});
}
