import { readFileSync } from 'node:fs';
import { type BrowserContext, devices, expect, test } from '@playwright/test';
import { pagePhoto, textPagePhoto } from './fixtures';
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

async function pdfPages(path: string): Promise<string[]> {
	const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
	const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)) }).promise;
	const out: string[] = [];
	for (let n = 1; n <= doc.numPages; n++) {
		const content = await (await doc.getPage(n)).getTextContent();
		out.push(
			content.items
				.map((i) => ('str' in i ? i.str : ''))
				.join(' ')
				.replace(/\s+/g, ' ')
		);
	}
	return out;
}

/**
 * The main flow, end to end, in every engine: pair, capture pages with the
 * camera and from the library, transfer, straighten, reorder, and export a
 * searchable PDF. Playwright's Firefox can't make direct links in CI, so there
 * the pages go through the relay: the path someone on mobile data takes.
 */
test('pair, capture, transfer, straighten, reorder and export a searchable PDF', async ({
	browser,
	browserName,
	baseURL
}) => {
	test.setTimeout(300_000);
	const viaRelay = browserName === 'firefox';
	const textPage = await textPagePhoto(browser);

	const pcSide = await pcContext(browser, browserName, baseURL);
	const phoneCtx = await browser.newContext({
		viewport: devices['Pixel 7'].viewport,
		hasTouch: true
	});
	if (viaRelay) await Promise.all([noDirect(pcSide.context), noDirect(phoneCtx)]);
	const pc = await pcSide.context.newPage();
	const errors: string[] = [];
	pc.on('pageerror', (e) => errors.push(e.message));
	await pc.goto('/app');
	await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
	const url = await pc.getByTestId('phone-url').inputValue();
	const phone = await phoneCtx.newPage();
	phone.on('pageerror', (e) => errors.push(`phone: ${e.message}`));
	await phone.goto(url);

	if (viaRelay) {
		await expect(pc.getByTestId('host-status')).toHaveText('No direct connection', {
			timeout: 30_000
		});
		await pc.getByRole('button', { name: 'Use the relay' }).click();
		await expect(phone.getByTestId('phone-status')).toContainText('through the relay');
	} else {
		await expect(phone.getByTestId('phone-status')).toContainText('Connected to your PC', {
			timeout: 20_000
		});
	}

	// Two with the camera, two from the library (the last one has real text on it).
	await phone.getByTestId('camera-input').setInputFiles(pagePhoto(3));
	await phone.getByTestId('camera-input').setInputFiles(pagePhoto(6));
	await phone.getByTestId('library-input').setInputFiles([pagePhoto(9), textPage]);
	await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(4, {
		timeout: 150_000
	});
	await expect(phone.getByText('On your PC')).toHaveCount(4);

	// Move the text page from last to first.
	const ids = () =>
		pc.getByTestId('pc-page').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.id));
	const before = await ids();
	for (const n of [4, 3, 2])
		await pc.getByRole('button', { name: `Move page ${n} earlier` }).click();
	expect(await ids()).toEqual([before[3], before[0], before[1], before[2]]);

	await pc.getByTestId('pdf-ocr').selectOption('eng');
	const download = pc.waitForEvent('download', { timeout: 180_000 });
	await pc.getByTestId('export-pdf').click();
	const pages = await pdfPages(await (await download).path());
	console.log(`[journey] ${browserName}${viaRelay ? ' (relay)' : ''}: ${pages.length} pages`);
	expect(pages).toHaveLength(4);
	// The page that was moved first is first in the PDF, and its text is searchable.
	expect(pages[0]).toContain('quick brown fox');
	expect(pages.slice(1).join(' ')).not.toContain('quick brown fox');

	expect(errors).toEqual([]);
	await pcSide.close();
	await phoneCtx.close();
});
