/**
 * Spike #3 / issue #7: detection on Ezra's real photos in testdata/real/.
 * Photos stay out of git. Corner annotations (testdata/real/annotations.json,
 * { "<file>": [[x,y] TL, TR, BR, BL] }) make the run score itself; without
 * them it writes overlays and a contact sheet for review.
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { detectPage } from './detect';
import { type Quad, cornerError } from './geometry';
import { overlay, readJpeg, writeContactSheet, writeJpeg } from './testing/jpeg';

const DIR = join(import.meta.dirname, '../../../testdata/real');
const OUT = join(import.meta.dirname, '../.eval-out/real');

it('detects pages in the real photo set', () => {
	if (!existsSync(DIR)) {
		console.log(`No real photos: add JPEGs to ${DIR}`);
		expect(true).toBe(true);
		return;
	}
	const files = readdirSync(DIR)
		.filter((f) => /\.jpe?g$/i.test(f))
		.sort();
	const heic = readdirSync(DIR).filter((f) => /\.hei[cf]$/i.test(f));
	const annotationsPath = join(DIR, 'annotations.json');
	const truth: Record<string, [number, number][]> = existsSync(annotationsPath)
		? (JSON.parse(readFileSync(annotationsPath, 'utf8')) as Record<string, [number, number][]>)
		: {};
	mkdirSync(OUT, { recursive: true });
	const sheet = [];
	const rows = [];
	for (const f of files) {
		const img = readJpeg(join(DIR, f));
		const t0 = performance.now();
		const found = detectPage(img, { returnWeak: true });
		const ms = performance.now() - t0;
		const t = truth[f];
		const tq = t ? (t.map(([x, y]) => ({ x, y })) as Quad) : null;
		const err = found && tq ? cornerError(found.quad, tq) : null;
		const quads: { quad: Quad; color: [number, number, number] }[] = [];
		if (tq) quads.push({ quad: tq, color: [0, 220, 90] });
		if (found) quads.push({ quad: found.quad, color: [255, 40, 40] });
		const view = overlay(img, quads);
		writeJpeg(join(OUT, f), view);
		sheet.push(view);
		rows.push({
			file: f,
			size: `${img.width}x${img.height}`,
			score: found ? Number(found.score.toFixed(3)) : 0,
			method: found?.method ?? 'none',
			quad: found?.quad.map((p) => [Math.round(p.x), Math.round(p.y)]),
			cornerError: err === null ? null : Number(err.toFixed(4)),
			ok: err === null ? null : err <= 0.02,
			ms: Math.round(ms)
		});
	}
	writeContactSheet(join(OUT, '_contact-sheet.jpg'), sheet);
	writeFileSync(
		join(OUT, '_results.json'),
		JSON.stringify({ heicSkipped: heic, rows }, null, '\t')
	);
	const scored = rows.filter((r) => r.ok !== null);
	console.log(
		`real photos: ${files.length} JPEG, ${heic.length} HEIC skipped; ` +
			(scored.length
				? `${scored.filter((r) => r.ok).length}/${scored.length} within 2% of the diagonal`
				: 'no annotations yet, review the contact sheet')
	);
	expect(rows.length).toBe(files.length);
});
