import { describe, expect, it } from 'vitest';
import {
	CELLS,
	COLS,
	DROP_DONE,
	H,
	LOOP,
	MOD,
	ON,
	PG,
	ROWS,
	STEPS,
	W,
	captionAt,
	cellsAt,
	makeCells,
	sceneAt,
	squareToQuad,
	stepAt,
	stepDone,
	stepProgress
} from './scene';

const PAGE = COLS * ROWS;

describe('steps', () => {
	it('finds the step for any time, wrapping round the loop', () => {
		expect(stepAt(0)).toBe(0);
		expect(stepAt(STEPS[1].start - 0.001)).toBe(0);
		for (let i = 1; i < STEPS.length; i++) expect(stepAt(STEPS[i]!.start)).toBe(i);
		expect(stepAt(LOOP - 0.001)).toBe(4);
		expect(stepAt(LOOP)).toBe(0);
		expect(stepAt(LOOP + STEPS[2].start)).toBe(2);
		expect(stepAt(-0.001)).toBe(4);
	});

	it('measures progress through the step', () => {
		expect(stepProgress(STEPS[1].start)).toBe(0);
		expect(stepProgress((STEPS[1].start + STEPS[2].start) / 2)).toBeCloseTo(0.5);
	});

	it('has a finished moment inside each step', () => {
		for (let i = 0; i < STEPS.length; i++) expect(stepAt(stepDone(i))).toBe(i);
	});
});

describe('perspective', () => {
	it('takes the unit square onto the quad, corner to corner', () => {
		const q = [
			{ x: 10, y: 20 },
			{ x: 90, y: 12 },
			{ x: 110, y: 160 },
			{ x: 4, y: 170 }
		] as const;
		const map = squareToQuad(q);
		const corners = [map(0, 0), map(1, 0), map(1, 1), map(0, 1)];
		corners.forEach((c, i) => {
			expect(c.x).toBeCloseTo(q[i]!.x, 9);
			expect(c.y).toBeCloseTo(q[i]!.y, 9);
		});
	});

	it('is a plain scale for a rectangle', () => {
		const map = squareToQuad([
			{ x: 0, y: 0 },
			{ x: 200, y: 0 },
			{ x: 200, y: 100 },
			{ x: 0, y: 100 }
		]);
		const c = map(0.25, 0.5);
		expect(c.x).toBeCloseTo(50, 9);
		expect(c.y).toBeCloseTo(50, 9);
	});
});

describe('cells', () => {
	it('gives every page cell exactly one cell, and every dark module a page cell', () => {
		const seen = new Set<number>();
		for (let i = 0; i < CELLS; i++) if (PG[i]! >= 0) seen.add(PG[i]!);
		expect(seen.size).toBe(PAGE);
		for (let i = 0; i < CELLS; i++) if (ON[i]) expect(PG[i]).toBeGreaterThanOrEqual(0);
		expect(new Set(MOD).size).toBe(CELLS);
	});

	it('keeps every visible cell on the canvas, all through the loop', () => {
		const c = makeCells();
		const outside: string[] = [];
		for (let t = 0; t < LOOP; t += 0.05) {
			cellsAt(t, c);
			for (let i = 0; i < CELLS; i++) {
				if (c.a[i]! < 0.01) continue;
				const h = c.s[i]! / 2;
				const x = c.x[i]!;
				const y = c.y[i]!;
				if (x - h < 0 || x + h > W || y - h < 0 || y + h > H)
					outside.push(`cell ${i} at t=${t.toFixed(2)}: ${x.toFixed(1)}, ${y.toFixed(1)}`);
			}
		}
		expect(outside.slice(0, 5)).toEqual([]);
	});

	it('never jumps: each step starts where the last one ended, and the loop joins up', () => {
		const a = makeCells();
		const b = makeCells();
		const joins = [...STEPS.slice(1).map((s) => s.start), LOOP];
		const jumps: string[] = [];
		for (const j of joins) {
			cellsAt(j - 1e-4, a);
			cellsAt(j + 1e-4, b);
			for (let i = 0; i < CELLS; i++) {
				const da = Math.abs(a.a[i]! - b.a[i]!);
				const dp = Math.hypot(a.x[i]! - b.x[i]!, a.y[i]! - b.y[i]!);
				if (da >= 0.01 || (a.a[i]! >= 0.01 && dp >= 0.5))
					jumps.push(`cell ${i} at ${j}: opacity ${da.toFixed(3)}, moved ${dp.toFixed(2)}`);
			}
		}
		expect(jumps.slice(0, 5)).toEqual([]);
	});

	it('moves smoothly from frame to frame', () => {
		const a = makeCells();
		const b = makeCells();
		let worst = 0;
		for (let t = 0; t < LOOP; t += 1 / 60) {
			cellsAt(t, a);
			cellsAt(t + 1 / 60, b);
			for (let i = 0; i < CELLS; i++) {
				if (a.a[i]! < 0.05 && b.a[i]! < 0.05) continue;
				worst = Math.max(worst, Math.hypot(a.x[i]! - b.x[i]!, a.y[i]! - b.y[i]!));
			}
		}
		expect(worst).toBeLessThan(40);
	});

	/** For each row of the page, the spread of its cells' y; for each column, of x. */
	function spread(t: number): number {
		const c = makeCells();
		cellsAt(t, c);
		const rows = Array.from({ length: ROWS }, () => [] as number[]);
		const cols = Array.from({ length: COLS }, () => [] as number[]);
		for (let i = 0; i < CELLS; i++) {
			const p = PG[i]!;
			if (p < 0) continue;
			rows[Math.floor(p / COLS)]!.push(c.y[i]!);
			cols[p % COLS]!.push(c.x[i]!);
		}
		let worst = 0;
		for (const v of [...rows, ...cols]) worst = Math.max(worst, Math.max(...v) - Math.min(...v));
		return worst;
	}

	it('straightens the page: upright rows and columns once step 4 is done, not before', () => {
		expect(spread(stepDone(2))).toBeGreaterThan(5);
		expect(spread(stepDone(3))).toBeLessThan(1e-3);
	});

	it('shows only the page once it lands, and nothing at the start of the loop', () => {
		const c = makeCells();
		cellsAt(stepDone(3), c);
		let visible = 0;
		for (let i = 0; i < CELLS; i++) if (c.a[i]! > 0.5) visible++;
		expect(visible).toBe(PAGE);
		cellsAt(0, c);
		expect(Math.max(...c.a)).toBe(0);
	});
});

describe('scene and card', () => {
	it('shows each step finished at its finished moment', () => {
		for (let i = 0; i < STEPS.length; i++) {
			const cap = captionAt(stepDone(i));
			expect(cap.step).toBe(i);
			expect(cap.shown).toBe(cap.text.length);
			expect(cap.status).toBe('done');
		}
		expect(captionAt(stepDone(4)).text).toBe('search invoice');
		expect(sceneAt(stepDone(4)).hit).toBe(1);
	});

	it('types the command before it runs', () => {
		const start = captionAt(0);
		expect(start.shown).toBe(0);
		expect(start.caret).toBe(true);
		expect(start.status).toBe('none');
		expect(captionAt(1.0).shown).toBeGreaterThan(0);
		expect(captionAt(2.0).status).toBe('busy');
	});

	it('counts the drop up to 100% as the last cell lands', () => {
		const s = STEPS[2].start;
		expect(captionAt(s + 1.0).statusText).toBe('0%');
		const mid = Number(captionAt(s + 2.4).statusText.replace('%', ''));
		expect(mid).toBeGreaterThan(0);
		expect(mid).toBeLessThan(100);
		expect(captionAt(s + DROP_DONE - 0.01).statusText).toMatch(/^(9\d|100)%$/);
		expect(captionAt(s + DROP_DONE + 0.01).statusText).toBe('Arrived');
		expect(DROP_DONE).toBeLessThan(stepDone(2) - s);
	});
});
