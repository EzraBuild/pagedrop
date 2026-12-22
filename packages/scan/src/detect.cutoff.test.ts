import { describe, expect, it } from 'vitest';
import { detectPage } from './detect';
import { dist } from './geometry';
import { renderSynthetic, syntheticSet } from './synthetic';

describe('a page that runs out of the frame', () => {
	it('uses the photo border as that side instead of a row of text', () => {
		// Synthetic photo 1 rendered 1200x900: its bottom-right corner falls below the frame.
		const spec = { ...syntheticSet()[0]!, width: 1200, height: 900, blur: 0 };
		const { image, quad } = renderSynthetic(spec);
		expect(quad[2].y).toBeGreaterThan(900);
		const found = detectPage(image)!;
		const diag = dist(quad[0], quad[2]);
		for (const i of [0, 1, 3]) expect(dist(found.quad[i]!, quad[i]!) / diag).toBeLessThan(0.02);
		expect(found.quad[2].y).toBeGreaterThan(890);
	});
});
