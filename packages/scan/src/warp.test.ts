import { describe, expect, it } from 'vitest';
import { projectPage } from './camera';
import { renderSynthetic, syntheticSet } from './synthetic';
import { PAGE_RATIOS, outputSize, snapRatio, warpPage } from './warp';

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
});
