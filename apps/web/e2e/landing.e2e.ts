import { type Page, expect, test } from '@playwright/test';

/** The stage's canvas, as an image, to see whether it moved. */
function frame(page: Page): Promise<string> {
	return page.getByTestId('stage-canvas').evaluate((c: HTMLCanvasElement) => c.toDataURL());
}

test.describe('landing hero stage', () => {
	test('plays, pauses, and jumps to a step', async ({ page }) => {
		const errors: string[] = [];
		page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
		page.on('pageerror', (e) => errors.push(e.message));
		await page.goto('/');
		const stage = page.getByTestId('hero-stage');
		await expect(stage).toHaveAttribute('data-playing', 'true');

		// Playing: the clock runs (the card types) and the picture changes.
		await expect(stage).toHaveAttribute('data-running', 'true');
		await expect(page.getByTestId('stage-card')).toContainText('scan /p#');
		const a = await frame(page);
		await page.waitForTimeout(400);
		expect(await frame(page)).not.toBe(a);

		// Paused: it holds still.
		const toggle = page.getByTestId('stage-toggle');
		await toggle.click();
		await expect(stage).toHaveAttribute('data-playing', 'false');
		await expect(toggle).toHaveAccessibleName('Play animation');
		const held = await frame(page);
		await page.waitForTimeout(400);
		expect(await frame(page)).toBe(held);

		// A step button shows that step, finished, while paused.
		const steps = page.getByTestId('stage-step');
		await expect(steps).toHaveCount(5);
		await steps.nth(3).click();
		await expect(stage).toHaveAttribute('data-step', '3');
		await expect(steps.nth(3)).toHaveAttribute('aria-current', 'step');
		await expect(page.getByTestId('stage-card')).toContainText('straighten + clean');
		await expect(page.getByTestId('stage-card')).toContainText('A4');

		// Playing again from a step starts that step, and the card types its command.
		await toggle.click();
		await steps.nth(1).click();
		await expect(stage).toHaveAttribute('data-step', '1');
		await expect(stage).toHaveAttribute('data-playing', 'true');
		await expect(page.getByTestId('stage-card')).toContainText('find');
		expect(errors).toEqual([]);
	});

	test('with reduced motion, shows the finished story and holds still', async ({ browser }) => {
		const ctx = await browser.newContext({ reducedMotion: 'reduce' });
		const page = await ctx.newPage();
		await page.goto('/');
		const stage = page.getByTestId('hero-stage');
		await expect(stage).toHaveAttribute('data-playing', 'false');
		await expect(stage).toHaveAttribute('data-step', '4');
		await expect(page.getByTestId('stage-card')).toContainText('search invoice');
		await expect(page.getByTestId('stage-card')).toContainText('1 match');
		const a = await frame(page);
		await page.waitForTimeout(500);
		expect(await frame(page)).toBe(a);

		// The steps still work, without movement.
		await page.getByTestId('stage-step').first().click();
		await expect(page.getByTestId('stage-card')).toContainText('Paired');
		await ctx.close();
	});

	test('mentions no Amharic, in words or in its script', async ({ page }) => {
		await page.goto('/');
		const text = await page.evaluate(() =>
			[
				document.title,
				document.body.innerText,
				...[...document.querySelectorAll('[alt], [aria-label], meta[content]')].map(
					(e) => e.getAttribute('alt') ?? e.getAttribute('aria-label') ?? e.getAttribute('content')
				)
			].join(' ')
		);
		expect(text).not.toMatch(/amharic/i);
		// Ethiopic, Ethiopic Supplement, Extended and Extended-A.
		expect(text).not.toMatch(/[\u1200-\u139f\u2d80-\u2ddf\uab00-\uab2f]/);
	});

	test("doesn't scroll sideways and keeps a clean console at each width", async ({ page }) => {
		const errors: string[] = [];
		page.on('console', (m) => m.type() === 'error' && errors.push(m.text()));
		page.on('pageerror', (e) => errors.push(e.message));
		await page.goto('/');
		for (const width of [1440, 1024, 390]) {
			await page.setViewportSize({ width, height: 900 });
			await page.waitForTimeout(150);
			expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBe(0);
			// The step labels fit their buttons, with a few pixels to spare for
			// fonts that render a little wider elsewhere.
			const tight = await page.getByTestId('stage-step').evaluateAll((els) =>
				els
					.map((e) => ({
						label: e.textContent?.trim(),
						spare: e.clientWidth - e.querySelector('.name')!.getBoundingClientRect().width
					}))
					.filter((x) => x.spare < 6)
			);
			expect(tight, `at ${width}px`).toEqual([]);
		}
		expect(errors).toEqual([]);
	});
});
