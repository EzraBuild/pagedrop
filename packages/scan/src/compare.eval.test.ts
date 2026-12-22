/* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-call,
   @typescript-eslint/no-unsafe-member-access,
   @typescript-eslint/no-unsafe-return -- OpenCV.js ships no types. */
/**
 * Spike #3: compare the TypeScript detector with two OpenCV.js methods on the
 * synthetic set: jscanify's method (reimplemented from jscanify 1.4.3's
 * findPaperContour/getCornerPoints) and the classic Canny + approxPolyDP method.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createRequire } from 'node:module';
import { expect, it } from 'vitest';
import { detectPage } from './detect';
import { type Point, type Quad, cornerError, orderQuad } from './geometry';
import type { RGBAImage } from './image';
import { renderSynthetic, syntheticSet } from './synthetic';

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- OpenCV.js ships no types.
type CV = any;

async function getCv(): Promise<CV> {
	// opencv-js 5 exports a Promise; older builds export the module with onRuntimeInitialized.
	// Loaded via require because the Emscripten module confuses ESM import wrappers.
	const m = createRequire(import.meta.url)('@techstark/opencv-js');
	if (m instanceof Promise) return await m;
	if (m.Mat) return m;
	await new Promise<void>((resolve) => (m.onRuntimeInitialized = () => resolve()));
	return m;
}

function toMat(cv: CV, img: RGBAImage) {
	const mat = new cv.Mat(img.height, img.width, cv.CV_8UC4);
	mat.data.set(img.data);
	return mat;
}

/** jscanify 1.4.3: Canny(50, 200) -> blur 3x3 -> Otsu -> largest contour -> quadrant extremes. */
function jscanify(cv: CV, img: RGBAImage): Quad | null {
	const src = toMat(cv, img);
	const rgb = new cv.Mat();
	// jscanify passes cv.imread's RGBA Mat to Canny, which accepts 1 or 3 channels; drop alpha.
	cv.cvtColor(src, rgb, cv.COLOR_RGBA2RGB);
	const edges = new cv.Mat();
	cv.Canny(rgb, edges, 50, 200);
	const blur = new cv.Mat();
	cv.GaussianBlur(edges, blur, new cv.Size(3, 3), 0, 0, cv.BORDER_DEFAULT);
	const thresh = new cv.Mat();
	cv.threshold(blur, thresh, 0, 255, cv.THRESH_OTSU);
	const contours = new cv.MatVector();
	const hierarchy = new cv.Mat();
	cv.findContours(thresh, contours, hierarchy, cv.RETR_CCOMP, cv.CHAIN_APPROX_SIMPLE);
	let best = -1;
	let bestArea = 0;
	for (let i = 0; i < contours.size(); i++) {
		const a = cv.contourArea(contours.get(i));
		if (a > bestArea) {
			bestArea = a;
			best = i;
		}
	}
	let quad: Quad | null = null;
	if (best >= 0) {
		const c = contours.get(best);
		const center = cv.minAreaRect(c).center as Point;
		const far: (Point | null)[] = [null, null, null, null];
		const farD = [0, 0, 0, 0];
		for (let i = 0; i < c.data32S.length; i += 2) {
			const p = { x: c.data32S[i], y: c.data32S[i + 1] };
			const d = Math.hypot(p.x - center.x, p.y - center.y);
			const k =
				p.x < center.x && p.y < center.y
					? 0
					: p.x > center.x && p.y < center.y
						? 1
						: p.x > center.x && p.y > center.y
							? 2
							: p.x < center.x && p.y > center.y
								? 3
								: -1;
			if (k >= 0 && d > farD[k]!) {
				farD[k] = d;
				far[k] = p;
			}
		}
		if (far.every(Boolean)) quad = far as Quad;
	}
	for (const m of [src, rgb, edges, blur, thresh, contours, hierarchy]) m.delete();
	return quad;
}

/** Classic: resize to 500 px tall, gray, blur 5x5, Canny(75, 200), first 4-point approxPolyDP. */
function classic(cv: CV, img: RGBAImage): Quad | null {
	const src = toMat(cv, img);
	const scale = 500 / img.height;
	const small = new cv.Mat();
	cv.resize(src, small, new cv.Size(Math.round(img.width * scale), 500), 0, 0, cv.INTER_AREA);
	const gray = new cv.Mat();
	cv.cvtColor(small, gray, cv.COLOR_RGBA2GRAY);
	cv.GaussianBlur(gray, gray, new cv.Size(5, 5), 0);
	const edges = new cv.Mat();
	cv.Canny(gray, edges, 75, 200);
	const contours = new cv.MatVector();
	const hierarchy = new cv.Mat();
	cv.findContours(edges, contours, hierarchy, cv.RETR_LIST, cv.CHAIN_APPROX_SIMPLE);
	const list = [];
	for (let i = 0; i < contours.size(); i++) {
		list.push({ i, area: cv.contourArea(contours.get(i)) });
	}
	list.sort((a, b) => b.area - a.area);
	let quad: Quad | null = null;
	for (const { i } of list.slice(0, 5)) {
		const c = contours.get(i);
		const approx = new cv.Mat();
		cv.approxPolyDP(c, approx, 0.02 * cv.arcLength(c, true), true);
		if (approx.rows === 4) {
			const pts: Point[] = [];
			for (let k = 0; k < 4; k++) {
				pts.push({ x: approx.data32S[k * 2] / scale, y: approx.data32S[k * 2 + 1] / scale });
			}
			quad = orderQuad(pts);
		}
		approx.delete();
		if (quad) break;
	}
	for (const m of [src, small, gray, edges, contours, hierarchy]) m.delete();
	return quad;
}

it('compares detectors on the synthetic set', async () => {
	const t0 = performance.now();
	const cv = await getCv();
	const cvLoadMs = performance.now() - t0;
	const methods = {
		pagedrop: (img: RGBAImage) => detectPage(img, { returnWeak: true })?.quad ?? null,
		jscanify: (img: RGBAImage) => jscanify(cv, img),
		classic: (img: RGBAImage) => classic(cv, img)
	};
	const rows: Record<string, unknown>[] = [];
	for (const spec of syntheticSet()) {
		const { image, quad } = renderSynthetic(spec);
		for (const [name, fn] of Object.entries(methods)) {
			const s = performance.now();
			const q = fn(image);
			const ms = performance.now() - s;
			const err = q ? cornerError(orderQuad(q), quad) : 1;
			rows.push({ id: spec.id, tag: spec.tags[0], method: name, ok: err <= 0.02, err, ms });
		}
	}
	const summary = Object.keys(methods).map((m) => {
		const r = rows.filter((x) => x.method === m);
		const ms = r.map((x) => x.ms as number).sort((a, b) => a - b);
		const byTag: Record<string, string> = {};
		for (const tag of new Set(r.map((x) => x.tag as string))) {
			const t = r.filter((x) => x.tag === tag);
			byTag[tag] = `${t.filter((x) => x.ok).length}/${t.length}`;
		}
		return {
			method: m,
			success: `${r.filter((x) => x.ok).length}/${r.length}`,
			medianMs: Math.round(ms[ms.length >> 1]!),
			byTag
		};
	});
	const out = join(import.meta.dirname, '../.eval-out');
	mkdirSync(out, { recursive: true });
	writeFileSync(
		join(out, 'compare.json'),
		JSON.stringify({ cvLoadMs: Math.round(cvLoadMs), summary, rows }, null, '\t')
	);
	expect(rows.length).toBe(syntheticSet().length * 3);
});
