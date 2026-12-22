import { describe, expect, it } from 'vitest';
import { projectPage } from './camera';
import {
	applyHomography,
	cornerError,
	estimateAspect,
	homography,
	isConvex,
	orderQuad,
	quadIoU,
	type Quad
} from './geometry';

const square = (x: number, y: number, s: number): Quad => [
	{ x, y },
	{ x: x + s, y },
	{ x: x + s, y: y + s },
	{ x, y: y + s }
];

describe('geometry', () => {
	it('maps corners exactly with a homography', () => {
		const src = square(0, 0, 1);
		const dst: Quad = [
			{ x: 10, y: 20 },
			{ x: 200, y: 35 },
			{ x: 230, y: 300 },
			{ x: 5, y: 280 }
		];
		const h = homography(src, dst);
		src.forEach((p, i) => {
			const q = applyHomography(h, p);
			expect(q.x).toBeCloseTo(dst[i]!.x, 6);
			expect(q.y).toBeCloseTo(dst[i]!.y, 6);
		});
	});

	it('orders shuffled corners as TL, TR, BR, BL', () => {
		const q: Quad = [
			{ x: 12, y: 8 },
			{ x: 110, y: 20 },
			{ x: 100, y: 140 },
			{ x: 3, y: 120 }
		];
		const shuffled = [q[2], q[0], q[3], q[1]];
		expect(orderQuad(shuffled)).toEqual(q);
		expect(isConvex(q)).toBe(true);
		expect(isConvex([q[0], q[2], q[1], q[3]])).toBe(false);
	});

	it('computes IoU and corner error', () => {
		expect(quadIoU(square(0, 0, 10), square(0, 0, 10))).toBeCloseTo(1, 6);
		expect(quadIoU(square(0, 0, 10), square(20, 20, 10))).toBe(0);
		expect(quadIoU(square(0, 0, 10), square(5, 0, 10))).toBeCloseTo(50 / 150, 6);
		const moved = square(0, 0, 100);
		moved[2] = { x: 103, y: 104 };
		expect(cornerError(moved, square(0, 0, 100))).toBeCloseTo(5 / Math.hypot(100, 100), 6);
	});

	it('recovers the true aspect ratio of a page photographed at an angle', () => {
		const cases = [
			{ w: 210, h: 297, rx: 35, ry: 10, rz: 4 },
			{ w: 210, h: 297, rx: -25, ry: 25, rz: -8 },
			{ w: 279.4, h: 215.9, rx: 30, ry: -20, rz: 90 },
			{ w: 80, h: 300, rx: 40, ry: 5, rz: 2 }
		];
		for (const c of cases) {
			const q = projectPage(c.w, c.h, {
				rx: c.rx,
				ry: c.ry,
				rz: c.rz,
				distance: 450,
				focal: 1600,
				width: 3000,
				height: 4000
			});
			const ordered = orderQuad(q);
			const est = estimateAspect(ordered, { x: 1500, y: 2000 });
			// The ordered quad's width is along whichever side became the top edge.
			const truth = Math.abs(c.rz) > 45 ? Math.min(c.w, c.h) / Math.max(c.w, c.h) : c.w / c.h;
			const naive =
				(Math.hypot(ordered[1].x - ordered[0].x, ordered[1].y - ordered[0].y) +
					Math.hypot(ordered[2].x - ordered[3].x, ordered[2].y - ordered[3].y)) /
				2 /
				((Math.hypot(ordered[3].x - ordered[0].x, ordered[3].y - ordered[0].y) +
					Math.hypot(ordered[2].x - ordered[1].x, ordered[2].y - ordered[1].y)) /
					2);
			expect(Math.abs(est - truth) / truth).toBeLessThan(0.01);
			// The naive side-length ratio is clearly worse for strong tilts.
			expect(Math.abs(naive - truth)).toBeGreaterThan(Math.abs(est - truth));
		}
	});
});
