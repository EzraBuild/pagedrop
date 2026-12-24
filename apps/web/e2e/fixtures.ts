import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import type { Browser } from '@playwright/test';
import jpeg from 'jpeg-js';
import { renderSynthetic, syntheticSet } from '@pagedrop/scan';

export interface TestPhoto {
	name: string;
	mimeType: string;
	buffer: Buffer;
	/** True page corners in the photo (TL, TR, BR, BL), for synthetic photos. */
	quad?: { x: number; y: number }[];
}

const cache = new Map<string, TestPhoto>();

/** A synthetic photo of a page (from the scan test set), as a real JPEG. */
export function pagePhoto(index: number, size = { width: 1200, height: 900 }): TestPhoto {
	const key = `${index}:${size.width}x${size.height}`;
	const hit = cache.get(key);
	if (hit) return hit;
	const spec = syntheticSet()[index % 36]!;
	const { image, quad } = renderSynthetic({ ...spec, ...size, blur: 0 });
	const data = jpeg.encode({ ...image, data: Buffer.from(image.data.buffer) }, 85).data;
	const photo = { name: `IMG_${1000 + index}.jpg`, mimeType: 'image/jpeg', buffer: data, quad };
	cache.set(key, photo);
	return photo;
}

/** A small valid PNG (solid grey, 400 x 300), to exercise the re-encode path. */
export function pngPhoto(): TestPhoto {
	// 1x1 grey PNG scaled up is too small (< 200 px); build an uncompressed 400x300 PNG.
	return { name: 'scan.png', mimeType: 'image/png', buffer: makePng(400, 300) };
}

function makePng(w: number, h: number): Buffer {
	const crcTable = new Uint32Array(256).map((_, n) => {
		let c = n;
		for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
		return c >>> 0;
	});
	const crc = (buf: Buffer) => {
		let c = 0xffffffff;
		for (const b of buf) c = crcTable[(c ^ b) & 0xff]! ^ (c >>> 8);
		return (c ^ 0xffffffff) >>> 0;
	};
	const chunk = (type: string, data: Buffer) => {
		const len = Buffer.alloc(4);
		len.writeUInt32BE(data.length);
		const td = Buffer.concat([Buffer.from(type), data]);
		const c = Buffer.alloc(4);
		c.writeUInt32BE(crc(td));
		return Buffer.concat([len, td, c]);
	};
	const ihdr = Buffer.alloc(13);
	ihdr.writeUInt32BE(w, 0);
	ihdr.writeUInt32BE(h, 4);
	ihdr[8] = 8; // bit depth
	ihdr[9] = 0; // greyscale
	// Raw scanlines: filter byte 0 + w grey pixels, stored in uncompressed deflate blocks.
	const raw = Buffer.alloc((w + 1) * h, 180);
	for (let y = 0; y < h; y++) raw[y * (w + 1)] = 0;
	const blocks: Buffer[] = [];
	for (let i = 0; i < raw.length; i += 65535) {
		const part = raw.subarray(i, i + 65535);
		const head = Buffer.alloc(5);
		head[0] = i + 65535 >= raw.length ? 1 : 0;
		head.writeUInt16LE(part.length, 1);
		head.writeUInt16LE(~part.length & 0xffff, 3);
		blocks.push(head, part);
	}
	let a = 1;
	let b = 0;
	for (const byte of raw) {
		a = (a + byte) % 65521;
		b = (b + a) % 65521;
	}
	const adler = Buffer.alloc(4);
	adler.writeUInt32BE(((b << 16) | a) >>> 0);
	const idat = Buffer.concat([Buffer.from([0x78, 0x01]), ...blocks, adler]);
	return Buffer.concat([
		Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
		chunk('IHDR', ihdr),
		chunk('IDAT', idat),
		chunk('IEND', Buffer.alloc(0))
	]);
}

const require = createRequire(import.meta.url);
export const ENGLISH = 'The quick brown fox jumps over the lazy dog';
/** Tesseract reads this line exactly; ኢትዮጵያ above it often comes out as አትዮጵያ (ኢ and አ look alike). */
export const AMHARIC = 'ሰላም ለዓለም';

/**
 * A photo of a real A4-shaped page with English and Amharic text, tilted on a
 * dark table. With `amharic: false` the Amharic lines become English ones: the
 * landing page's pictures use that, so the site shows no Amharic writing.
 */
export async function textPagePhoto(
	browser: Browser,
	{ amharic = true }: { amharic?: boolean } = {}
): Promise<TestPhoto> {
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
		${
			amharic
				? `<p class="am" lang="am">ኢትዮጵያ</p>
		<p class="am" lang="am">${AMHARIC}</p>`
				: `<p>Total due: 1,250.00, by 31 January.</p>
		<p>Thank you for your business.</p>`
		}
	</div></body></html>`);
	await page.evaluate(async () => {
		await document.fonts.ready;
		return true;
	});
	const buffer = await page.screenshot({ type: 'jpeg', quality: 92 });
	await page.close();
	return { name: 'IMG_TEXT.jpg', mimeType: 'image/jpeg', buffer };
}
