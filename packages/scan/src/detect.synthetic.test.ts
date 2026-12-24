/**
 * Detection quality on the synthetic set. Success = every corner within 2% of
 * the page diagonal of the true corner. Writes a per-image report for the docs.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { detectPage } from './detect';
import { cornerError, quadIoU } from './geometry';
import { renderSynthetic, syntheticSet } from './synthetic';
import { SUCCESS_CORNER_ERROR } from './testing/gate';
import { writeOverlay } from './testing/jpeg';

describe('page detection on the synthetic set', () => {
	it('finds at least 90% of pages', { timeout: 300_000 }, () => {
		const out = join(import.meta.dirname, '../.eval-out');
		mkdirSync(join(out, 'synthetic'), { recursive: true });
		const rows = syntheticSet().map((spec) => {
			const { image, quad } = renderSynthetic(spec);
			const t0 = performance.now();
			const found = detectPage(image, { returnWeak: true });
			const ms = performance.now() - t0;
			const err = found ? cornerError(found.quad, quad) : 1;
			if (err > SUCCESS_CORNER_ERROR || process.env.EVAL_OVERLAYS) {
				writeOverlay(join(out, 'synthetic', spec.id + '.jpg'), image, [
					{ quad, color: [0, 220, 90] },
					...(found ? [{ quad: found.quad, color: [255, 40, 40] as [number, number, number] }] : [])
				]);
			}
			return {
				id: spec.id,
				tags: spec.tags,
				ok: err <= SUCCESS_CORNER_ERROR,
				cornerError: Number(err.toFixed(4)),
				iou: found ? Number(quadIoU(found.quad, quad).toFixed(3)) : 0,
				score: found ? Number(found.score.toFixed(3)) : 0,
				method: found?.method ?? 'none',
				ms: Math.round(ms)
			};
		});
		writeFileSync(join(out, 'synthetic.json'), JSON.stringify(rows, null, '\t'));
		const passed = rows.filter((r) => r.ok).length;
		console.table(
			rows.map(({ id, ok, cornerError, iou, score, method, ms }) => ({
				id,
				ok,
				cornerError,
				iou,
				score,
				method,
				ms
			}))
		);
		console.log(`synthetic: ${passed}/${rows.length} within 2% of the diagonal`);
		expect(passed / rows.length).toBeGreaterThanOrEqual(0.9);
	});
});
