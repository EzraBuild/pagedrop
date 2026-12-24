import { describe, expect, it } from 'vitest';
import { projectPage } from './camera';
import { detectPage } from './detect';
import { enhance } from './enhance';
import { cornerError } from './geometry';
import type { RGBAImage } from './image';
import { renderSynthetic, syntheticSet } from './synthetic';
import { SUCCESS_CORNER_ERROR } from './testing/gate';
import { PAGE_RATIOS, outputSize, snapRatio, warpPage } from './warp';

/** Pixels darker than `limit` (luminance) within `border` px of the edges. */
function darkEdgePixels(img: RGBAImage, border: number, limit: number): number {
	let dark = 0;
	for (let y = 0; y < img.height; y++) {
		for (let x = 0; x < img.width; x++) {
			const inside =
				x >= border && y >= border && x < img.width - border && y < img.height - border;
			if (inside) continue;
			const i = (y * img.width + x) * 4;
			const l = 0.299 * img.data[i]! + 0.587 * img.data[i + 1]! + 0.114 * img.data[i + 2]!;
			if (l < limit) dark++;
		}
	}
	return dark;
}

/** Straightens and cleans every page the detector finds correctly; lists those with a dark edge. */
function linedPages(trim: (size: { trim: number }) => number): { pages: number; lined: string[] } {
	const lined: string[] = [];
	let pages = 0;
	for (const spec of syntheticSet()) {
		const { image, quad: truth } = renderSynthetic(spec);
		const found = detectPage(image, { returnWeak: true });
		// Only pages the detector gets right: a missed page is the detection gate's business.
		if (!found || cornerError(found.quad, truth) > SUCCESS_CORNER_ERROR) continue;
		pages++;
		const size = outputSize(found.quad, image);
		const page = enhance(warpPage(image, found.quad, size.width, size.height, trim(size)), 'color');
		const dark = darkEdgePixels(page, 3, 128);
		if (dark) lined.push(`${spec.id}: ${dark} dark px`);
	}
	return { pages, lined };
}

describe('snapRatio', () => {
	it('snaps near-A4 and near-Letter ratios, portrait and landscape', () => {
		expect(snapRatio(0.71).shape).toBe('a4');
		expect(snapRatio(0.71).ratio).toBeCloseTo(PAGE_RATIOS.a4, 6);
		expect(snapRatio(1.4).ratio).toBeCloseTo(1 / PAGE_RATIOS.a4, 6);
		expect(snapRatio(0.77).shape).toBe('letter');
		expect(snapRatio(0.3)).toEqual({ ratio: 0.3, shape: 'other' });
	});
});

describe('outputSize', () => {
	it('gives a tilted A4 photo exact A4 proportions at about the photo resolution', () => {
		const quad = projectPage(210, 297, {
			rx: 30,
			ry: 12,
			rz: 3,
			distance: 450,
			focal: 1600,
			width: 3000,
			height: 4000
		});
		const out = outputSize(quad, { width: 3000, height: 4000 });
		expect(out.shape).toBe('a4');
		expect(out.width / out.height).toBeCloseTo(PAGE_RATIOS.a4, 2);
		// About as many pixels as the page covers in the photo, never upscaled past 300 dpi A4.
		const photographed = Math.max(
			Math.hypot(quad[3].x - quad[0].x, quad[3].y - quad[0].y),
			Math.hypot(quad[2].x - quad[1].x, quad[2].y - quad[1].y)
		);
		expect(out.height).toBeGreaterThanOrEqual(Math.round(photographed) - 1);
		expect(out.height).toBeLessThan(photographed * 1.3);
		expect(Math.max(out.width, out.height)).toBeLessThanOrEqual(3508);
	});
});

describe('warpPage', () => {
	it('straightens a photographed page so only paper is left', () => {
		const spec = { ...syntheticSet()[0]!, width: 900, height: 1200 };
		const { image, quad } = renderSynthetic(spec);
		const size = outputSize(quad, image);
		const out = warpPage(image, quad, size.width, size.height);
		// Sample a 2 px frame just inside the edges: it should be paper (bright), not table.
		let sum = 0;
		let n = 0;
		for (let y = 2; y < out.height - 2; y += 7) {
			for (const x of [2, out.width - 3]) {
				const i = (y * out.width + x) * 4;
				sum += (out.data[i]! + out.data[i + 1]! + out.data[i + 2]!) / 3;
				n++;
			}
		}
		expect(sum / n).toBeGreaterThan(170);
	});

	it('trims a few pixels from each side, at the same scale', () => {
		const { image, quad } = renderSynthetic({ ...syntheticSet()[0]!, width: 900, height: 1200 });
		const size = outputSize(quad, image);
		const out = warpPage(image, quad, size.width, size.height, 5);
		expect([out.width, out.height]).toEqual([size.width - 10, size.height - 10]);
		expect(size.trim).toBe(Math.max(2, Math.round(0.004 * Math.max(size.width, size.height))));
	});

	it(
		'leaves no dark line along the edges of found pages (synthetic set)',
		{ timeout: 300_000 },
		() => {
			const { pages, lined } = linedPages((size) => (process.env.NO_TRIM ? 0 : size.trim));
			expect(pages).toBeGreaterThanOrEqual(32);
			expect(lined).toEqual([]);
		}
	);
});
