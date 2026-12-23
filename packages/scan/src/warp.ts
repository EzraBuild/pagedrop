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

/**
 * Cut from each side of a straightened page, as a fraction of its long side
 * (at least 2 px). Found corners can sit a pixel or two outside the paper, and
 * the outermost pixels blend paper with the table; shadow removal then turns
 * that sliver into a dark line. On the synthetic set, 0.2% already clears it
 * on every page; 0.4% (about 1 mm on A4) leaves room for blurrier real photos.
 */
export const EDGE_TRIM = 0.004;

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

/**
 * Output size for a page: its real proportions, at about the photo's own
 * resolution, and the pixels to trim from each side when warping (`warpPage`).
 */
export function outputSize(
	quad: Quad,
	imageSize: { width: number; height: number },
	maxSide = MAX_OUTPUT_SIDE
): { width: number; height: number; ratio: number; shape: PageShape; trim: number } {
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
	const trim = Math.max(2, Math.round(EDGE_TRIM * Math.max(width, height)));
	return { width, height, ratio, shape, trim };
}

/**
 * Perspective warp with bilinear sampling. Pixels outside the photo come out white.
 * The quad maps onto `width` x `height`; `trim` pixels are then cut from every
 * side, so the result is (width - 2 trim) x (height - 2 trim) at the same scale.
 */
export function warpPage(
	img: RGBAImage,
	quad: Quad,
	width: number,
	height: number,
	trim = 0
): RGBAImage {
	const t = Math.max(0, Math.min(trim, Math.floor((Math.min(width, height) - 1) / 2)));
	const outW = width - 2 * t;
	const outH = height - 2 * t;
	const out = createRGBA(outW, outH);
	// Maps output pixels to photo pixels: the quad's corners sit `t` pixels outside the output.
	const h = homography(
		[
			{ x: -t, y: -t },
			{ x: outW + t, y: -t },
			{ x: outW + t, y: outH + t },
			{ x: -t, y: outH + t }
		],
		quad
	);
	const [a, b, c, d, e, f, g, hh] = h;
	const src = img.data;
	const W = img.width;
	const H = img.height;
	const dst = out.data;
	let o = 0;
	for (let y = 0; y < outH; y++) {
		const py = y + 0.5;
		for (let x = 0; x < outW; x++, o += 4) {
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
