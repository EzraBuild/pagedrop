/**
 * The launch GIF (docs/launch/demo.gif), recorded from the real app
 * (pnpm shots): the phone takes two photos, the PC straightens them, and the
 * exported PDF, rendered with pdf.js, pops up. About 10 seconds, looping.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { type Page, devices, expect, test } from '@playwright/test';
import gifenc from 'gifenc';
import { pagePhoto, textPagePhoto } from '../fixtures';

// gifenc is CommonJS: take its functions from the default export.
const { GIFEncoder, applyPalette, quantize } = gifenc;
const require = createRequire(import.meta.url);
const OUT = join(import.meta.dirname, '../../../../docs/launch/demo.gif');
const W = 960;
const H = 540;
const STAGE = 'https://stage.test/';

interface Frame {
	phone: Buffer;
	pc: Buffer;
	pdf?: string;
	delay: number;
}

test('launch GIF', async ({ browser }) => {
	test.setTimeout(300_000);
	// English only: no Amharic writing in the launch materials.
	const text = await textPagePhoto(browser, { amharic: false });

	const pcCtx = await browser.newContext({
		viewport: { width: 1280, height: 800 },
		colorScheme: 'dark'
	});
	const pc = await pcCtx.newPage();
	await pc.goto('/app');
	await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
	const url = await pc.getByTestId('phone-url').inputValue();
	const phoneCtx = await browser.newContext({ ...devices['Pixel 7'], colorScheme: 'dark' });
	const phone = await phoneCtx.newPage();
	await phone.goto(url);
	await expect(phone.getByTestId('phone-status')).toContainText('Connected to your PC', {
		timeout: 20_000
	});
	await pc.mouse.move(0, 0);

	const frames: Frame[] = [];
	// The PC is shown down to the export buttons: the help note under them
	// names Amharic, which the launch materials leave out. Fail if it moves up.
	const PC_SHOWN = 650;
	const snap = async (delay: number) => {
		const top = await pc.evaluate(() => {
			const note = [...document.querySelectorAll('p')].find((p) =>
				p.textContent?.includes('Text reading runs on this computer')
			);
			return note ? note.getBoundingClientRect().top : null;
		});
		if (top !== null && top < PC_SHOWN)
			throw new Error(`The export note is in shot (top ${top}); show less of the PC.`);
		frames.push({
			phone: await phone.screenshot(),
			pc: await pc.screenshot({ clip: { x: 0, y: 0, width: 1280, height: PC_SHOWN } }),
			delay
		});
	};
	const ready = pc.locator('[data-testid="pc-page"][data-processed="true"]');
	/** Record frames until `done` is true: the real pace of the app. */
	const record = async (done: () => boolean | Promise<boolean>, every = 300) => {
		for (let i = 0; i < 30 && !(await done()); i++) await snap(every);
		await snap(every);
	};

	await snap(1200);
	await phone.getByTestId('camera-input').setInputFiles(text);
	await record(async () => (await ready.count()) === 1);
	frames.at(-1)!.delay = 900;
	await phone.getByTestId('camera-input').setInputFiles(pagePhoto(6));
	await record(async () => (await ready.count()) === 2);
	frames.at(-1)!.delay = 700;

	await pc.getByTestId('pdf-ocr').selectOption('eng');
	await pc.mouse.move(0, 0);
	const download = pc.waitForEvent('download', { timeout: 120_000 });
	await pc.getByTestId('export-pdf').click();
	let saved = false;
	void download.then(() => (saved = true));
	await record(() => saved, 400);
	const pdfBytes = readFileSync(await (await download).path());

	// The stage: one page that renders the PDF and draws every frame side by side.
	const stage = await pcCtx.newPage();
	const pdfjs = dirname(require.resolve('pdfjs-dist/package.json'));
	await stage.route(`${STAGE}**`, (route) => {
		const path = new URL(route.request().url()).pathname;
		if (path === '/pdf.mjs')
			return route.fulfill({
				path: join(pdfjs, 'build/pdf.min.mjs'),
				contentType: 'text/javascript'
			});
		if (path === '/pdf.worker.mjs')
			return route.fulfill({
				path: join(pdfjs, 'build/pdf.worker.min.mjs'),
				contentType: 'text/javascript'
			});
		return route.fulfill({
			body: '<!doctype html><body style="margin:0;background:#050505">',
			contentType: 'text/html'
		});
	});
	await stage.goto(STAGE);
	const pdfPage = await stage.evaluate(async (b64) => {
		// Served by the stage route above; typed from pdfjs-dist.
		const src = '/pdf.mjs';
		const lib = (await import(src)) as typeof import('pdfjs-dist');
		lib.GlobalWorkerOptions.workerSrc = '/pdf.worker.mjs';
		const data = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
		const doc = await lib.getDocument({ data }).promise;
		const page = await doc.getPage(1);
		const viewport = page.getViewport({ scale: 1.2 });
		const canvas = document.createElement('canvas');
		canvas.width = viewport.width;
		canvas.height = viewport.height;
		await page.render({ canvas, canvasContext: canvas.getContext('2d')!, viewport }).promise;
		return canvas.toDataURL('image/png');
	}, pdfBytes.toString('base64'));
	const last = frames.at(-1)!;
	frames.push({ ...last, pdf: pdfPage, delay: 2600 });

	// Fit the whole thing into about 10 seconds by scaling the recorded stretches.
	const total = frames.reduce((n, f) => n + f.delay, 0);
	const scale = Math.min(1, 10_000 / total);
	for (const f of frames) f.delay = Math.max(80, Math.round(f.delay * scale));

	const gif = GIFEncoder();
	for (const f of frames) {
		const rgba = await compose(stage, f);
		const palette = quantize(rgba, 256);
		gif.writeFrame(applyPalette(rgba, palette), W, H, { palette, delay: f.delay, repeat: 0 });
	}
	gif.finish();
	writeFileSync(OUT, gif.bytes());
	console.log(
		`[demo] ${frames.length} frames, ${(frames.reduce((n, f) => n + f.delay, 0) / 1000).toFixed(1)} s`
	);

	await pcCtx.close();
	await phoneCtx.close();
});

/** Draws the phone (left) and the PC (right) on one 960 x 540 frame; returns RGBA pixels. */
async function compose(stage: Page, f: Frame): Promise<Uint8Array> {
	const b64 = await stage.evaluate(
		async ({ phone, pc, pdf, W, H }) => {
			const load = async (src: string) => {
				const img = new Image();
				img.src = src;
				await img.decode();
				return img;
			};
			const canvas = document.createElement('canvas');
			canvas.width = W;
			canvas.height = H;
			const ctx = canvas.getContext('2d')!;
			ctx.fillStyle = '#050505';
			ctx.fillRect(0, 0, W, H);
			ctx.imageSmoothingQuality = 'high';
			const frame = (img: HTMLImageElement, x: number, y: number, w: number) => {
				const h = (img.naturalHeight * w) / img.naturalWidth;
				ctx.drawImage(img, x, y, w, h);
				ctx.strokeStyle = 'rgba(255,255,255,0.2)';
				ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
				return h;
			};
			ctx.font = '11px ui-monospace, Consolas, monospace';
			ctx.fillStyle = '#858585';
			ctx.fillText('PHONE', 24, 30);
			ctx.fillText('PC', 268, 30);
			frame(await load(`data:image/png;base64,${phone}`), 24, 44, 216);
			const pcH = frame(await load(`data:image/png;base64,${pc}`), 268, 44, 668);
			if (pdf) {
				const doc = await load(pdf);
				const w = 250;
				const h = (doc.naturalHeight * w) / doc.naturalWidth;
				const x = 268 + 668 / 2 - w / 2;
				const y = 60;
				ctx.fillStyle = 'rgba(5,5,5,0.6)';
				ctx.fillRect(268, 44, 668, pcH);
				frame(doc, x, y, w);
				ctx.fillStyle = '#c6f135';
				ctx.fillText('THE PDF · 2 PAGES · SEARCHABLE TEXT', x, Math.min(H - 16, y + h + 22));
			}
			const data = ctx.getImageData(0, 0, W, H).data;
			let s = '';
			for (let i = 0; i < data.length; i += 0x8000)
				s += String.fromCharCode(...data.subarray(i, i + 0x8000));
			return btoa(s);
		},
		{ phone: f.phone.toString('base64'), pc: f.pc.toString('base64'), pdf: f.pdf, W, H }
	);
	return new Uint8Array(Buffer.from(b64, 'base64'));
}
