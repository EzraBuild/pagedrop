import { describe, expect, it } from 'vitest';
import { PAPER, fit, pageBox } from './export';

describe('pageBox', () => {
	it('uses A4 or Letter, turned to match the page', () => {
		expect(pageBox('a4', 'a4', 2480, 3508)).toEqual(PAPER.a4);
		expect(pageBox('a4', 'a4', 3508, 2480)).toEqual({ w: PAPER.a4.h, h: PAPER.a4.w });
		expect(pageBox('letter', 'a4', 2480, 3508)).toEqual(PAPER.letter);
		expect(pageBox('auto', 'letter', 2550, 3300)).toEqual(PAPER.letter);
		expect(pageBox('auto', 'a4', 2480, 3508)).toEqual(PAPER.a4);
	});

	it('keeps a receipt its own length at A4 width', () => {
		const box = pageBox('auto', 'other', 800, 3000);
		expect(box.w).toBeCloseTo(PAPER.a4.w);
		expect(box.h).toBeCloseTo((PAPER.a4.w * 3000) / 800);
	});
});

describe('fit', () => {
	it('centres an A4 page on Letter paper without stretching it', () => {
		const r = fit(PAPER.letter, 2480, 3508);
		expect(r.width / r.height).toBeCloseTo(2480 / 3508, 5);
		expect(r.width).toBeLessThanOrEqual(PAPER.letter.w + 1e-9);
		expect(r.height).toBeLessThanOrEqual(PAPER.letter.h + 1e-9);
		expect(r.x).toBeCloseTo((PAPER.letter.w - r.width) / 2);
	});
});
