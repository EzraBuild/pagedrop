/**
 * The scan look: even out shadows and light falloff, turn the paper white,
 * keep the ink. Works on a straightened page.
 *
 * 1. Estimate the paper's colour everywhere: shrink the page, dilate so ink
 *    disappears (it's darker than paper), blur. That is the light falling on
 *    the paper, including shadows and colour casts.
 * 2. Divide each pixel by it: paper becomes ~1.0 everywhere, ink stays dark.
 * 3. Stretch to the scan look; for black and white, threshold each pixel
 *    against its neighbourhood (Bradley) so faint pencil survives.
 */
import { type RGBAImage, createRGBA, downscale } from './image';

export type EnhanceMode = 'original' | 'color' | 'gray' | 'bw';

export const ENHANCE_MODES: { mode: EnhanceMode; label: string }[] = [
	{ mode: 'color', label: 'Colour' },
	{ mode: 'gray', label: 'Grayscale' },
	{ mode: 'bw', label: 'Black & white' },
	{ mode: 'original', label: 'Original' }
];

/** Working size for the light estimate. */
const BG_SIDE = 320;
/** Paper above this (relative to the local paper colour) comes out pure white. */
const WHITE = 0.9;
/** Ink below this comes out pure black. */
const BLACK = 0.12;

interface Background {
	width: number;
	height: number;
	/** Per-channel paper colour at the working size, 0-255. */
	r: Float32Array;
	g: Float32Array;
	b: Float32Array;
}

/** Square max (grow = true) or min filter, separable. */
function rankFilter(
	src: Float32Array,
	w: number,
	h: number,
	r: number,
	grow: boolean
): Float32Array {
	const pick = grow ? Math.max : Math.min;
	const tmp = new Float32Array(w * h);
	const out = new Float32Array(w * h);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			let m = src[y * w + x]!;
			for (let k = Math.max(0, x - r); k <= Math.min(w - 1, x + r); k++)
				m = pick(m, src[y * w + k]!);
			tmp[y * w + x] = m;
		}
	}
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			let m = tmp[y * w + x]!;
			for (let k = Math.max(0, y - r); k <= Math.min(h - 1, y + r); k++)
				m = pick(m, tmp[k * w + x]!);
			out[y * w + x] = m;
		}
	}
	return out;
}

function boxBlur(src: Float32Array, w: number, h: number, r: number): Float32Array {
	const tmp = new Float32Array(w * h);
	const out = new Float32Array(w * h);
	for (let y = 0; y < h; y++) {
		let sum = 0;
		let n = 0;
		for (let k = 0; k <= Math.min(w - 1, r); k++, n++) sum += src[y * w + k]!;
		for (let x = 0; x < w; x++) {
			tmp[y * w + x] = sum / n;
			const add = x + r + 1;
			const drop = x - r;
			if (add < w) {
				sum += src[y * w + add]!;
				n++;
			}
			if (drop >= 0) {
				sum -= src[y * w + drop]!;
				n--;
			}
		}
	}
	for (let x = 0; x < w; x++) {
		let sum = 0;
		let n = 0;
		for (let k = 0; k <= Math.min(h - 1, r); k++, n++) sum += tmp[k * w + x]!;
		for (let y = 0; y < h; y++) {
			out[y * w + x] = sum / n;
			const add = y + r + 1;
			const drop = y - r;
			if (add < h) {
				sum += tmp[add * w + x]!;
				n++;
			}
			if (drop >= 0) {
				sum -= tmp[drop * w + x]!;
				n--;
			}
		}
	}
	return out;
}

export function estimateBackground(page: RGBAImage): Background {
	const { image: small } = downscale(page, BG_SIDE);
	const { width: w, height: h, data } = small;
	const n = w * h;
	const chans = [new Float32Array(n), new Float32Array(n), new Float32Array(n)];
	for (let i = 0; i < n; i++) {
		chans[0]![i] = data[i * 4]!;
		chans[1]![i] = data[i * 4 + 1]!;
		chans[2]![i] = data[i * 4 + 2]!;
	}
	// Ink is thin and dark: a max filter wider than a stroke removes it. The min filter that
	// follows (together, a closing) puts large dark areas such as a shadow back where they
	// were, so a hard shadow edge doesn't leave a line. A light blur smooths what's left.
	// Wider than stamps, logos and bold headings (about 5% of the page); far smaller than a shadow.
	const dil = Math.max(3, Math.round(Math.max(w, h) / 20));
	const [r, g, b] = chans.map((c) => {
		const closed = rankFilter(rankFilter(c, w, h, dil, true), w, h, dil, false);
		const m = boxBlur(closed, w, h, 1);
		for (let i = 0; i < n; i++) if (m[i]! < 24) m[i] = 24; // never divide by (near) zero
		return m;
	}) as [Float32Array, Float32Array, Float32Array];
	return { width: w, height: h, r, g, b };
}

/** Bilinear lookup in the small background map, for a pixel of the full page. */
function sampler(bg: Background, W: number, H: number) {
	const sx = bg.width / W;
	const sy = bg.height / H;
	return (map: Float32Array, x: number, y: number): number => {
		const fx = Math.min(bg.width - 1.001, Math.max(0, (x + 0.5) * sx - 0.5));
		const fy = Math.min(bg.height - 1.001, Math.max(0, (y + 0.5) * sy - 0.5));
		const x0 = Math.floor(fx);
		const y0 = Math.floor(fy);
		const ax = fx - x0;
		const ay = fy - y0;
		const i = y0 * bg.width + x0;
		return (
			map[i]! * (1 - ax) * (1 - ay) +
			map[i + 1]! * ax * (1 - ay) +
			map[i + bg.width]! * (1 - ax) * ay +
			map[i + bg.width + 1]! * ax * ay
		);
	};
}

const stretch = (v: number) => Math.min(1, Math.max(0, (v - BLACK) / (WHITE - BLACK)));

export function enhance(page: RGBAImage, mode: EnhanceMode): RGBAImage {
	if (mode === 'original') return page;
	const { width: W, height: H, data: src } = page;
	const bg = estimateBackground(page);
	const at = sampler(bg, W, H);
	const out = createRGBA(W, H);
	const dst = out.data;
	const gray = mode === 'color' ? null : new Float32Array(W * H);

	for (let y = 0; y < H; y++) {
		for (let x = 0; x < W; x++) {
			const i = y * W + x;
			const o = i * 4;
			const r = stretch(src[o]! / at(bg.r, x, y));
			const g = stretch(src[o + 1]! / at(bg.g, x, y));
			const b = stretch(src[o + 2]! / at(bg.b, x, y));
			if (gray) {
				gray[i] = 255 * (0.299 * r + 0.587 * g + 0.114 * b);
			} else {
				dst[o] = 255 * r;
				dst[o + 1] = 255 * g;
				dst[o + 2] = 255 * b;
				dst[o + 3] = 255;
			}
		}
	}
	if (!gray) return out;

	if (mode === 'gray') {
		for (let i = 0; i < W * H; i++) {
			const v = gray[i]!;
			dst[i * 4] = dst[i * 4 + 1] = dst[i * 4 + 2] = v;
			dst[i * 4 + 3] = 255;
		}
		return out;
	}

	// Black and white: darker than 85% of the local mean is ink (Bradley & Roth).
	const radius = Math.max(8, Math.round(Math.min(W, H) / 60));
	const mean = boxBlur(gray, W, H, radius);
	for (let i = 0; i < W * H; i++) {
		const v = gray[i]!;
		const ink = v < mean[i]! * 0.85 && v < 225;
		const c = ink ? 0 : 255;
		dst[i * 4] = dst[i * 4 + 1] = dst[i * 4 + 2] = c;
		dst[i * 4 + 3] = 255;
	}
	return out;
}
