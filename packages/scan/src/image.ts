/** Minimal image types and filters. Shapes match the browser's ImageData. */

export interface RGBAImage {
	width: number;
	height: number;
	data: Uint8ClampedArray;
}

export interface GrayImage {
	width: number;
	height: number;
	data: Float32Array;
}

export function createRGBA(width: number, height: number): RGBAImage {
	return { width, height, data: new Uint8ClampedArray(width * height * 4) };
}

/**
 * Downscales by area averaging so the longer side is at most `maxSide`.
 * Returns the image and the factor (small / original). Never upscales.
 */
export function downscale(img: RGBAImage, maxSide: number): { image: RGBAImage; scale: number } {
	const scale = Math.min(1, maxSide / Math.max(img.width, img.height));
	if (scale === 1) return { image: img, scale };
	const w = Math.max(1, Math.round(img.width * scale));
	const h = Math.max(1, Math.round(img.height * scale));
	const out = createRGBA(w, h);
	const fx = img.width / w;
	const fy = img.height / h;
	const src = img.data;
	for (let y = 0; y < h; y++) {
		const y0 = Math.floor(y * fy);
		const y1 = Math.max(y0 + 1, Math.floor((y + 1) * fy));
		for (let x = 0; x < w; x++) {
			const x0 = Math.floor(x * fx);
			const x1 = Math.max(x0 + 1, Math.floor((x + 1) * fx));
			let r = 0;
			let g = 0;
			let b = 0;
			let n = 0;
			for (let yy = y0; yy < y1; yy++) {
				let i = (yy * img.width + x0) * 4;
				for (let xx = x0; xx < x1; xx++, i += 4) {
					r += src[i]!;
					g += src[i + 1]!;
					b += src[i + 2]!;
					n++;
				}
			}
			const o = (y * w + x) * 4;
			out.data[o] = r / n;
			out.data[o + 1] = g / n;
			out.data[o + 2] = b / n;
			out.data[o + 3] = 255;
		}
	}
	return { image: out, scale: w / img.width };
}

/** Rec. 601 luma, 0-255. */
export function toGray(img: RGBAImage): GrayImage {
	const n = img.width * img.height;
	const out = new Float32Array(n);
	const d = img.data;
	for (let i = 0, j = 0; i < n; i++, j += 4) {
		out[i] = 0.299 * d[j]! + 0.587 * d[j + 1]! + 0.114 * d[j + 2]!;
	}
	return { width: img.width, height: img.height, data: out };
}

/** One channel (0 = R, 1 = G, 2 = B) as a gray image. */
export function channel(img: RGBAImage, c: 0 | 1 | 2): GrayImage {
	const n = img.width * img.height;
	const out = new Float32Array(n);
	for (let i = 0; i < n; i++) out[i] = img.data[i * 4 + c]!;
	return { width: img.width, height: img.height, data: out };
}

function gaussianKernel(sigma: number): Float32Array {
	const r = Math.max(1, Math.ceil(sigma * 3));
	const k = new Float32Array(r * 2 + 1);
	let sum = 0;
	for (let i = -r; i <= r; i++) {
		const v = Math.exp(-(i * i) / (2 * sigma * sigma));
		k[i + r] = v;
		sum += v;
	}
	for (let i = 0; i < k.length; i++) k[i]! /= sum;
	return k;
}

/** Separable Gaussian blur with clamped edges. */
export function gaussianBlur(g: GrayImage, sigma: number): GrayImage {
	if (sigma <= 0) return g;
	const { width: w, height: h } = g;
	const k = gaussianKernel(sigma);
	const r = (k.length - 1) / 2;
	const src = g.data;
	const tmp = new Float32Array(w * h);
	const out = new Float32Array(w * h);
	const kl = k.length;
	// Horizontal pass: pad each row so the inner loop has no bounds checks.
	const row = new Float32Array(w + 2 * r);
	for (let y = 0; y < h; y++) {
		const base = y * w;
		for (let x = 0; x < w; x++) row[x + r] = src[base + x]!;
		for (let i = 0; i < r; i++) {
			row[i] = src[base]!;
			row[w + r + i] = src[base + w - 1]!;
		}
		for (let x = 0; x < w; x++) {
			let s = 0;
			for (let i = 0; i < kl; i++) s += row[x + i]! * k[i]!;
			tmp[base + x] = s;
		}
	}
	// Vertical pass over whole rows for cache-friendly access.
	for (let y = 0; y < h; y++) {
		const base = y * w;
		for (let i = 0; i < kl; i++) {
			let yy = y + i - r;
			yy = yy < 0 ? 0 : yy >= h ? h - 1 : yy;
			const kv = k[i]!;
			const sb = yy * w;
			for (let x = 0; x < w; x++) out[base + x]! += tmp[sb + x]! * kv;
		}
	}
	return { width: w, height: h, data: out };
}

export interface Gradient {
	width: number;
	height: number;
	gx: Float32Array;
	gy: Float32Array;
	mag: Float32Array;
}

/** Sobel gradient of a gray image. */
export function sobel(g: GrayImage): Gradient {
	const { width: w, height: h, data: d } = g;
	const gx = new Float32Array(w * h);
	const gy = new Float32Array(w * h);
	const mag = new Float32Array(w * h);
	for (let y = 1; y < h - 1; y++) {
		for (let x = 1; x < w - 1; x++) {
			const i = y * w + x;
			const a = d[i - w - 1]!,
				b = d[i - w]!,
				c = d[i - w + 1]!;
			const l = d[i - 1]!,
				r = d[i + 1]!;
			const e = d[i + w - 1]!,
				f = d[i + w]!,
				k = d[i + w + 1]!;
			const sx = c + 2 * r + k - (a + 2 * l + e);
			const sy = e + 2 * f + k - (a + 2 * b + c);
			gx[i] = sx;
			gy[i] = sy;
			mag[i] = Math.hypot(sx, sy);
		}
	}
	return { width: w, height: h, gx, gy, mag };
}

/**
 * Colour gradient: per pixel, the gradient of whichever of R, G, B changes most.
 * Finds page edges that differ from the background in colour but not brightness.
 */
export function colorGradient(img: RGBAImage, sigma: number): Gradient {
	const grads = ([0, 1, 2] as const).map((c) => sobel(gaussianBlur(channel(img, c), sigma)));
	const [g0, g1, g2] = grads as [Gradient, Gradient, Gradient];
	const n = img.width * img.height;
	for (let i = 0; i < n; i++) {
		let best = g0;
		if (g1.mag[i]! > best.mag[i]!) best = g1;
		if (g2.mag[i]! > best.mag[i]!) best = g2;
		if (best !== g0) {
			g0.gx[i] = best.gx[i]!;
			g0.gy[i] = best.gy[i]!;
			g0.mag[i] = best.mag[i]!;
		}
	}
	return g0;
}

/** Value at the given fraction (0-1) of the non-zero values, via a 4096-bin histogram. */
export function percentile(values: Float32Array, p: number): number {
	let max = 0;
	let count = 0;
	for (let i = 0; i < values.length; i++) {
		const v = values[i]!;
		if (v > 0) {
			count++;
			if (v > max) max = v;
		}
	}
	if (!count) return 0;
	const BINS = 4096;
	const hist = new Uint32Array(BINS);
	const f = (BINS - 1) / max;
	for (let i = 0; i < values.length; i++) {
		const v = values[i]!;
		if (v > 0) hist[Math.floor(v * f)]!++;
	}
	const target = Math.min(count - 1, Math.floor(p * count));
	let seen = 0;
	for (let b = 0; b < BINS; b++) {
		seen += hist[b]!;
		if (seen > target) return (b + 0.5) / f;
	}
	return max;
}
