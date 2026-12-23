import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { type Browser, devices, expect, test } from '@playwright/test';
import type { TestPhoto } from './fixtures';
import { pcContext } from './helpers';

test.skip(
	({ browserName }) => browserName === 'firefox',
	"Playwright's Firefox gathers no ICE candidates in CI."
);

const require = createRequire(import.meta.url);
const ENGLISH = 'The quick brown fox jumps over the lazy dog';
/** Tesseract reads this line exactly; ኢትዮጵያ above it often comes out as አትዮጵያ (ኢ and አ look alike). */
const AMHARIC = 'ሰላም ለዓለም';

/** A photo of a real A4-shaped page with English and Amharic text, tilted on a dark table. */
async function textPagePhoto(browser: Browser): Promise<TestPhoto> {
	const font = readFileSync(
		require.resolve('@fontsource/noto-sans-ethiopic/files/noto-sans-ethiopic-ethiopic-400-normal.woff2')
	).toString('base64');
	const page = await browser.newPage({ viewport: { width: 1600, height: 1200 } });
	await page.setContent(`<!doctype html><html><head><style>
		@font-face { font-family: Eth; src: url(data:font/woff2;base64,${font}) format('woff2'); }
		body { margin: 0; width: 1600px; height: 1200px; background: #2b2620;
			display: flex; align-items: center; justify-content: center; }
		.page { width: 742px; height: 1050px; background: #f3efe6; box-sizing: border-box; padding: 70px;
			transform: perspective(1800px) rotateX(10deg) rotateZ(-4deg);
			font: 30px/1.5 Georgia, serif; color: #1a1a1a; }
		h1 { font-size: 44px; margin: 0 0 30px; }
		.am { font-family: Eth; font-size: 56px; margin-top: 40px; }
	</style></head><body><div class="page">
		<h1>Pagedrop export</h1>
		<p>${ENGLISH}.</p>
		<p>Invoice number 4821, paid in full.</p>
		<p class="am" lang="am">ኢትዮጵያ</p>
		<p class="am" lang="am">${AMHARIC}</p>
	</div></body></html>`);
	await page.evaluate(async () => {
		await document.fonts.ready;
		return true;
	});
	const buffer = await page.screenshot({ type: 'jpeg', quality: 92 });
	await page.close();
	return { name: 'IMG_TEXT.jpg', mimeType: 'image/jpeg', buffer };
}

async function pdfText(path: string): Promise<{ text: string; size: number[] }> {
	const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
	const doc = await pdfjs.getDocument({ data: new Uint8Array(readFileSync(path)) }).promise;
	const page = await doc.getPage(1);
	const content = await page.getTextContent();
	const text = content.items.map((i) => ('str' in i ? i.str : '')).join(' ');
	return { text: text.replace(/\s+/g, ' '), size: page.view };
}

test('exports a searchable PDF in English and Amharic, and single pages', async ({
	browser,
	browserName,
	baseURL
}) => {
	test.setTimeout(240_000);
	const photo = await textPagePhoto(browser);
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
	await phone.getByTestId('camera-input').setInputFiles(photo);
	await expect(pc.locator('[data-testid="pc-page"][data-processed="true"]')).toHaveCount(1, {
		timeout: 60_000
	});

	await pc.getByTestId('pdf-ocr').selectOption('eng+amh');
	// Auto sizing is unit-tested; browsers render this tilted page differently, so pin the size.
	await pc.getByTestId('pdf-size').selectOption('a4');
	const pdfDownload = pc.waitForEvent('download', { timeout: 180_000 });
	await pc.getByTestId('export-pdf').click();
	const pdf = await pdfDownload;
	expect(pdf.suggestedFilename()).toMatch(/^pagedrop-\d{4}-\d{2}-\d{2}\.pdf$/);
	const { text, size } = await pdfText(await pdf.path());
	console.log(`[ocr] ${browserName}: ${text.slice(0, 200)}`);
	expect(text).toContain('quick brown fox');
	expect(text).toContain(AMHARIC);
	// A4 is 595 x 842 points.
	expect(size.map(Math.round)).toEqual([0, 0, 595, 842]);
	await expect(pc.getByText('with searchable text')).toBeVisible();

	for (const type of ['JPG', 'PNG'] as const) {
		const dl = pc.waitForEvent('download');
		await pc.getByRole('button', { name: type, exact: true }).click();
		const file = await dl;
		expect(file.suggestedFilename()).toMatch(new RegExp(`page-1\\.${type.toLowerCase()}$`));
		const head = readFileSync(await file.path()).subarray(0, 4);
		// JPEG files start with FF D8 FF, PNG files with 89 50 4E 47.
		expect(head.toString('hex')).toMatch(type === 'JPG' ? /^ffd8ff/ : /^89504e47$/);
	}
	await pcSide.close();
	await phoneCtx.close();
});
