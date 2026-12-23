/**
 * Straightens a page: maps the four corners in the photo onto a rectangle
 * with the page's real proportions.
 */
import { type Point, type Quad, dist, estimateAspect, homography } from './geometry';
import { type RGBAImage, createRGBA } from './image';

/** Standard page shapes (width / height, portrait). */
export const PAGE_RATIOS = {
	a4: 210 / 297,
	letter: 215.9 / 279.4
} as const;

/** The long side of an A4 page at 300 dpi. Larger outputs add size, not detail. */
export const MAX_OUTPUT_SIDE = 3508;

export type PageShape = 'a4' | 'letter' | 'other';

/**
 * Snaps a measured ratio to A4 or Letter (portrait or landscape) when it's
 * within `tolerance`, since a slightly-off estimate of a real A4 page should
 * still come out exactly A4.
 */
export function snapRatio(ratio: number, tolerance = 0.03): { ratio: number; shape: PageShape } {
	for (const shape of ['a4', 'letter'] as const) {
		for (const r of [PAGE_RATIOS[shape], 1 / PAGE_RATIOS[shape]]) {
			if (Math.abs(ratio - r) / r <= tolerance) return { ratio: r, shape };
		}
	}
	return { ratio, shape: 'other' };
}

/** Output size for a page: its real proportions, at about the photo's own resolution. */
export function outputSize(
	quad: Quad,
	imageSize: { width: number; height: number },
	maxSide = MAX_OUTPUT_SIDE
): { width: number; height: number; ratio: number; shape: PageShape } {
	const center: Point = { x: imageSize.width / 2, y: imageSize.height / 2 };
	const { ratio, shape } = snapRatio(estimateAspect(quad, center));
	// Keep roughly the resolution the photo has along the page's longer side.
	const w = Math.max(dist(quad[0], quad[1]), dist(quad[3], quad[2]));
	const h = Math.max(dist(quad[0], quad[3]), dist(quad[1], quad[2]));
	let height = Math.max(h, w / ratio);
	let width = height * ratio;
	const s = Math.min(1, maxSide / Math.max(width, height));
	width = Math.max(1, Math.round(width * s));
	height = Math.max(1, Math.round(height * s));
	return { width, height, ratio, shape };
}

/** Perspective warp with bilinear sampling. Pixels outside the photo come out white. */
export function warpPage(img: RGBAImage, quad: Quad, width: number, height: number): RGBAImage {
	const out = createRGBA(width, height);
	// Maps output pixels to photo pixels.
	const h = homography(
		[
			{ x: 0, y: 0 },
			{ x: width, y: 0 },
			{ x: width, y: height },
			{ x: 0, y: height }
		],
		quad
	);
	const [a, b, c, d, e, f, g, hh] = h;
	const src = img.data;
	const W = img.width;
	const H = img.height;
	const dst = out.data;
	let o = 0;
	for (let y = 0; y < height; y++) {
		const py = y + 0.5;
		for (let x = 0; x < width; x++, o += 4) {
			const px = x + 0.5;
			const w = g * px + hh * py + 1;
			const sx = (a * px + b * py + c) / w - 0.5;
			const sy = (d * px + e * py + f) / w - 0.5;
			const x0 = Math.floor(sx);
			const y0 = Math.floor(sy);
			if (x0 < 0 || y0 < 0 || x0 >= W - 1 || y0 >= H - 1) {
				dst[o] = dst[o + 1] = dst[o + 2] = 255;
				dst[o + 3] = 255;
				continue;
			}
			const fx = sx - x0;
			const fy = sy - y0;
			const i00 = (y0 * W + x0) * 4;
			const i10 = i00 + 4;
			const i01 = i00 + W * 4;
			const i11 = i01 + 4;
			const w00 = (1 - fx) * (1 - fy);
			const w10 = fx * (1 - fy);
			const w01 = (1 - fx) * fy;
			const w11 = fx * fy;
			dst[o] = src[i00]! * w00 + src[i10]! * w10 + src[i01]! * w01 + src[i11]! * w11;
			dst[o + 1] =
				src[i00 + 1]! * w00 + src[i10 + 1]! * w10 + src[i01 + 1]! * w01 + src[i11 + 1]! * w11;
			dst[o + 2] =
				src[i00 + 2]! * w00 + src[i10 + 2]! * w10 + src[i01 + 2]! * w01 + src[i11 + 2]! * w11;
			dst[o + 3] = 255;
		}
	}
	return out;
}

/** The whole photo as a quad (for "use the whole photo"). */
export function fullQuad(width: number, height: number): Quad {
	return [
		{ x: 0, y: 0 },
		{ x: width, y: 0 },
		{ x: width, y: height },
		{ x: 0, y: height }
	];
}
