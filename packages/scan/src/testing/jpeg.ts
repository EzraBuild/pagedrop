/** JPEG read/write and debug overlays for the evaluation (Node only). */
import { readFileSync, writeFileSync } from 'node:fs';
import jpeg from 'jpeg-js';
import type { Quad } from '../geometry';
import { type RGBAImage, downscale } from '../image';

export function readJpeg(path: string): RGBAImage {
	const d = jpeg.decode(readFileSync(path), { useTArray: true, maxMemoryUsageInMB: 2048 });
	return { width: d.width, height: d.height, data: new Uint8ClampedArray(d.data.buffer) };
}

export function writeJpeg(path: string, img: RGBAImage, quality = 80): void {
	writeFileSync(path, jpeg.encode({ ...img, data: Buffer.from(img.data.buffer) }, quality).data);
}

/** Writes a downscaled copy with quads drawn on it (green = truth, red = found). */
export function writeOverlay(
	path: string,
	img: RGBAImage,
	quads: { quad: Quad; color: [number, number, number] }[],
	maxSide = 800
): void {
	const { image, scale } = downscale(img, maxSide);
	const out = { ...image, data: new Uint8ClampedArray(image.data) };
	for (const { quad, color } of quads) {
		for (let i = 0; i < 4; i++) {
			const a = quad[i]!;
			const b = quad[(i + 1) % 4]!;
			const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * scale) + 1;
			for (let s = 0; s <= steps; s++) {
				const x = Math.round((a.x + ((b.x - a.x) * s) / steps) * scale);
				const y = Math.round((a.y + ((b.y - a.y) * s) / steps) * scale);
				for (let dy = -1; dy <= 1; dy++) {
					for (let dx = -1; dx <= 1; dx++) {
						const xx = x + dx;
						const yy = y + dy;
						if (xx < 0 || yy < 0 || xx >= out.width || yy >= out.height) continue;
						const o = (yy * out.width + xx) * 4;
						out.data[o] = color[0];
						out.data[o + 1] = color[1];
						out.data[o + 2] = color[2];
					}
				}
			}
		}
	}
	writeJpeg(path, out);
}

/** Tiles images into one JPEG for quick visual review. */
export function writeContactSheet(path: string, images: RGBAImage[], cols = 6, cell = 280): void {
	const rows = Math.ceil(images.length / cols);
	const sheet = {
		width: cols * cell,
		height: Math.max(1, rows) * cell,
		data: new Uint8ClampedArray(cols * cell * Math.max(1, rows) * cell * 4).fill(30)
	};
	images.forEach((img, i) => {
		const { image } = downscale(img, cell - 8);
		const ox = (i % cols) * cell + Math.floor((cell - image.width) / 2);
		const oy = Math.floor(i / cols) * cell + Math.floor((cell - image.height) / 2);
		for (let y = 0; y < image.height; y++) {
			for (let x = 0; x < image.width; x++) {
				const s = (y * image.width + x) * 4;
				const d = ((oy + y) * sheet.width + ox + x) * 4;
				sheet.data[d] = image.data[s]!;
				sheet.data[d + 1] = image.data[s + 1]!;
				sheet.data[d + 2] = image.data[s + 2]!;
				sheet.data[d + 3] = 255;
			}
		}
	});
	writeJpeg(path, sheet, 85);
}

/** Copy of an image with quads drawn on it, downscaled to `maxSide`. */
export function overlay(
	img: RGBAImage,
	quads: { quad: Quad; color: [number, number, number] }[],
	maxSide = 800
): RGBAImage {
	const { image, scale } = downscale(img, maxSide);
	const out = { ...image, data: new Uint8ClampedArray(image.data) };
	for (const { quad, color } of quads) {
		for (let i = 0; i < 4; i++) {
			const a = quad[i]!;
			const b = quad[(i + 1) % 4]!;
			const steps = Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) * scale) + 1;
			for (let s = 0; s <= steps; s++) {
				const x = Math.round((a.x + ((b.x - a.x) * s) / steps) * scale);
				const y = Math.round((a.y + ((b.y - a.y) * s) / steps) * scale);
				for (let dy = -2; dy <= 2; dy++) {
					for (let dx = -2; dx <= 2; dx++) {
						const xx = x + dx;
						const yy = y + dy;
						if (xx < 0 || yy < 0 || xx >= out.width || yy >= out.height) continue;
						const o = (yy * out.width + xx) * 4;
						out.data[o] = color[0];
						out.data[o + 1] = color[1];
						out.data[o + 2] = color[2];
					}
				}
			}
		}
	}
	return out;
}
