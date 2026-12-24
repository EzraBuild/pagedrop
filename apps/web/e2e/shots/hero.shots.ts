/**
 * The landing hero (pnpm shots): the page at 1440, 1024 and 390 in both
 * themes, each step of the stage finished, and a GIF of the whole loop.
 * Written to docs/screenshots as 51-*.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { type Page, test } from '@playwright/test';
import gifenc from 'gifenc';
import { LOOP, STEPS, stepDone } from '../../src/lib/landing/scene';

// gifenc is CommonJS: take its functions from the default export.
const { GIFEncoder, applyPalette, quantize } = gifenc;
const OUT = join(import.meta.dirname, '../../../../docs/screenshots');
const GIF_W = 440;
const FPS = 8;

async function open(page: Page, theme: 'dark' | 'light'): Promise<void> {
	await page.addInitScript((t) => {
		localStorage.setItem('pagedrop:debug', '1');
		localStorage.setItem('pagedrop:theme', t);
	}, theme);
	await page.goto('/');
	await page.waitForFunction(() => 'pagedropStage' in window);
}

/** Draws moment t of the loop, paused, and waits for the card to catch up. */
async function seek(page: Page, t: number): Promise<void> {
	await page.evaluate((t) => {
		(window as unknown as { pagedropStage: { seek(t: number): void } }).pagedropStage.seek(t);
		return new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
	}, t);
}

/** A PNG scaled to the GIF's width, as RGBA pixels, decoded in a blank page. */
async function rgba(decoder: Page, png: Buffer): Promise<{ data: Uint8Array; h: number }> {
	const { b64, h } = await decoder.evaluate(
		async ({ src, w }) => {
			const img = new Image();
			img.src = src;
			await img.decode();
			const h = Math.round((img.naturalHeight * w) / img.naturalWidth);
			const c = document.createElement('canvas');
			c.width = w;
			c.height = h;
			const ctx = c.getContext('2d')!;
			ctx.imageSmoothingQuality = 'high';
			ctx.drawImage(img, 0, 0, w, h);
			const data = ctx.getImageData(0, 0, w, h).data;
			let s = '';
			for (let i = 0; i < data.length; i += 0x8000)
				s += String.fromCharCode(...data.subarray(i, i + 0x8000));
			return { b64: btoa(s), h };
		},
		{ src: `data:image/png;base64,${png.toString('base64')}`, w: GIF_W }
	);
	return { data: new Uint8Array(Buffer.from(b64, 'base64')), h };
}

test('hero screenshots and GIF', async ({ browser }) => {
	test.setTimeout(300_000);
	mkdirSync(OUT, { recursive: true });

	for (const theme of ['dark', 'light'] as const) {
		for (const width of [1440, 1024, 390]) {
			const ctx = await browser.newContext({
				viewport: { width, height: 900 },
				colorScheme: theme
			});
			const page = await ctx.newPage();
			await open(page, theme);
			await seek(page, 10.2);
			await page.screenshot({ path: join(OUT, `51-hero-${theme}-${width}.png`) });
			if (width === 390) {
				await page.getByTestId('hero-stage').scrollIntoViewIfNeeded();
				await page.getByTestId('hero-stage').screenshot({
					path: join(OUT, `51-stage-${theme}-390.png`)
				});
			}
			await ctx.close();
		}
	}

	const ctx = await browser.newContext({
		viewport: { width: 1440, height: 900 },
		colorScheme: 'dark'
	});
	const page = await ctx.newPage();
	await open(page, 'dark');
	const stage = page.getByTestId('hero-stage');
	for (let i = 0; i < STEPS.length; i++) {
		await seek(page, stepDone(i));
		await stage.screenshot({ path: join(OUT, `51-step-${i + 1}.png`) });
	}

	// Hold the cursor blink, the spinner and the line sweep: they run on the
	// wall clock, not on the stage's time. And drop the soft glow: a GIF's
	// 256 colours turn it into a hard-edged disc.
	await page.addStyleTag({
		content:
			'*, *::before, *::after { animation-play-state: paused !important; } .stage { --stage-glow: 0 !important; }'
	});
	const decoder = await ctx.newPage();
	const shots: Uint8Array[] = [];
	let h = 0;
	for (let t = 0; t < LOOP; t += 1 / FPS) {
		await seek(page, t);
		const f = await rgba(decoder, await stage.screenshot());
		shots.push(f.data);
		h = f.h;
	}

	// One palette for the whole loop, from a sample of frames, plus a colour
	// no frame uses, for "unchanged since the last frame". Most of each frame
	// doesn't change, and runs of that one index compress to almost nothing.
	const sample = shots.filter((_, i) => i % 6 === 0);
	const joined = new Uint8Array(sample.reduce((n, f) => n + f.length, 0));
	sample.reduce((at, f) => (joined.set(f, at), at + f.length), 0);
	const palette = quantize(joined, 255);
	const KEEP = palette.length;
	palette.push([255, 0, 255]);
	const gif = GIFEncoder();
	let frames = 0;
	let prev: Uint8Array | null = null;
	let pending: { index: Uint8Array; delay: number; first: boolean } | null = null;
	const flush = () => {
		if (!pending) return;
		gif.writeFrame(pending.index, GIF_W, h, {
			palette,
			delay: Math.round(pending.delay),
			repeat: 0,
			transparent: !pending.first,
			transparentIndex: KEEP,
			dispose: 1
		});
		frames++;
	};
	for (const data of shots) {
		const index = applyPalette(data, palette);
		if (prev) {
			const delta = new Uint8Array(index.length);
			let changed = 0;
			for (let i = 0; i < index.length; i++) {
				if (index[i] === prev[i]) delta[i] = KEEP;
				else {
					delta[i] = index[i]!;
					changed++;
				}
			}
			prev = index;
			if (changed === 0) {
				pending!.delay += 1000 / FPS;
				continue;
			}
			flush();
			pending = { index: delta, delay: 1000 / FPS, first: false };
		} else {
			prev = index;
			pending = { index, delay: 1000 / FPS, first: true };
		}
	}
	flush();
	gif.finish();
	writeFileSync(join(OUT, '51-hero.gif'), gif.bytes());
	console.log(`[hero] ${frames} frames, ${(gif.bytes().length / 1024).toFixed(0)} KB`);
	await ctx.close();
});
