import { expect, test } from '@playwright/test';

test('home page renders with a clean console', async ({ page }) => {
	const errors: string[] = [];
	page.on('console', (msg) => {
		if (msg.type() === 'error') errors.push(msg.text());
	});
	page.on('pageerror', (err) => errors.push(err.message));

	await page.goto('/');
	await expect(page.getByRole('heading', { level: 1 })).toHaveText(
		'Scan with your phone. The PDF lands on your PC.'
	);
	await expect(page.getByRole('link', { name: 'Open Pagedrop' }).first()).toHaveAttribute(
		'href',
		'/app'
	);
	expect(errors).toEqual([]);
});
