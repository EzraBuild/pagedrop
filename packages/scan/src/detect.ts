/**
 * Finds the four corners of a page in a photo.
 *
 * 1. Work on a copy downscaled to 640 px with colour-aware gradients.
 * 2. Candidates: quads built from long straight edges (oriented Hough lines),
 *    plus the outline of the brightest low-colour region (paper).
 * 3. Score each candidate by how well all four sides sit on real edges, how
 *    consistently the inside is brighter than the outside, and its size.
 * 4. Snap the best candidates' sides to the nearby edge pixels and rescore.
 */
import { type Point, type Quad, isConvex, orderQuad, polygonArea } from './geometry';
import {
	type Gradient,
	type GrayImage,
	type RGBAImage,
	colorGradient,
	downscale,
	gaussianBlur,
	percentile,
	toGray
} from './image';

export interface Detection {
	/** Corners in the original image's pixels: TL, TR, BR, BL. */
	quad: Quad;
	/** 0-1. Below ~0.45 the result should be checked by the user. */
	score: number;
	method: 'lines' | 'region';
}

export interface DetectOptions {
	/** Longer side of the working copy. Default 640. */
	workSize?: number;
	/** Return the best candidate even when it scores below the acceptance threshold. */
	returnWeak?: boolean;
}

/** Below this score no page is reported. */
export const MIN_SCORE = 0.32;

interface Line {
	nx: number;
	ny: number;
	rho: number;
	theta: number;
	votes: number;
}

interface Ctx {
	W: number;
	H: number;
	grad: Gradient;
	gray: GrayImage;
	/** Every locally-maximal gradient above the noise floor: finds faint page edges. */
	faint: Uint8Array;
	/** Strong edges (top 10% of gradients). */
	high: number;
	/** Gradient magnitude that counts as "something is there", from the noise level. */
	floor: number;
}

interface Candidate {
	quad: Quad;
	method: 'lines' | 'region';
	score: number;
}

export function detectPage(img: RGBAImage, opts: DetectOptions = {}): Detection | null {
	const { image: small, scale } = downscale(img, opts.workSize ?? 640);
	const W = small.width;
	const H = small.height;
	const grad = colorGradient(small, 1.2);
	const high = Math.max(20, percentile(grad.mag, 0.9));
	const floor = Math.max(10, 2.5 * percentile(grad.mag, 0.5));
	const faint = canny(grad, floor, floor);
	const gray = gaussianBlur(toGray(small), 1.5);
	const ctx: Ctx = { W, H, grad, gray, faint, high, floor };

	const candidates: Candidate[] = [];
	// The photo's own borders are candidate sides too, for pages that run out of the frame.
	const lines = [...houghLines(ctx), ...borderLines(W, H)];
	for (const quad of quadsFromLines(lines, ctx)) {
		candidates.push({ quad, method: 'lines', score: 0 });
	}
	const region = regionQuad(small, ctx);
	if (region) candidates.push({ quad: region, method: 'region', score: 0 });
	if (!candidates.length) return null;

	for (const c of candidates) c.score = scoreQuad(c.quad, ctx, true);
	candidates.sort((a, b) => b.score - a.score);
	candidates.length = Math.min(candidates.length, 40);
	for (const c of candidates) c.score = scoreQuad(c.quad, ctx);
	candidates.sort((a, b) => b.score - a.score);

	let best: Candidate | null = null;
	for (const c of candidates.slice(0, 10)) {
		const refined = refineQuad(c.quad, ctx);
		const score = refined ? scoreQuad(refined, ctx) : 0;
		const pick = refined && score >= c.score - 0.02 ? { ...c, quad: refined, score } : c;
		if (!best || pick.score > best.score) best = pick;
	}
	if (!best || (best.score < MIN_SCORE && !opts.returnWeak)) return null;
	best = { ...best, quad: refineCorners(best.quad, ctx) };
	return {
		quad: best.quad.map((p) => ({ x: p.x / scale, y: p.y / scale })) as Quad,
		score: best.score,
		method: best.method
	};
}

// ---------------------------------------------------------------- edges

/** Non-maximum suppression and hysteresis on a gradient. 1 = edge. */
function canny(g: Gradient, high: number, low: number): Uint8Array {
	const { width: w, height: h, gx, gy, mag } = g;
	const thin = new Float32Array(w * h);
	for (let y = 1; y < h - 1; y++) {
		for (let x = 1; x < w - 1; x++) {
			const i = y * w + x;
			const m = mag[i]!;
			if (m < low) continue;
			const ax = Math.abs(gx[i]!);
			const ay = Math.abs(gy[i]!);
			let a: number;
			let b: number;
			if (ay <= ax * 0.4142) {
				a = mag[i - 1]!;
				b = mag[i + 1]!;
			} else if (ax <= ay * 0.4142) {
				a = mag[i - w]!;
				b = mag[i + w]!;
			} else if (gx[i]! * gy[i]! > 0) {
				a = mag[i - w - 1]!;
				b = mag[i + w + 1]!;
			} else {
				a = mag[i - w + 1]!;
				b = mag[i + w - 1]!;
			}
			if (m >= a && m >= b) thin[i] = m;
		}
	}
	const out = new Uint8Array(w * h);
	const stack: number[] = [];
	for (let i = 0; i < w * h; i++) {
		if (thin[i]! >= high && !out[i]) {
			out[i] = 1;
			stack.push(i);
			while (stack.length) {
				const j = stack.pop()!;
				const jx = j % w;
				for (let dy = -1; dy <= 1; dy++) {
					for (let dx = -1; dx <= 1; dx++) {
						const x = jx + dx;
						const k = j + dy * w + dx;
						if (x < 0 || x >= w || k < 0 || k >= w * h) continue;
						if (!out[k] && thin[k]! >= low) {
							out[k] = 1;
							stack.push(k);
						}
					}
				}
			}
		}
	}
	return out;
}

// ---------------------------------------------------------------- lines

const THETA_BINS = 180;

/** Hough transform where each edge pixel only votes near its own gradient direction. */
function houghLines(ctx: Ctx): Line[] {
	const { W, H, grad, faint: edges } = ctx;
	const rhoMax = Math.ceil(Math.hypot(W, H));
	const rhoBins = rhoMax * 2 + 1;
	const acc = new Float32Array(THETA_BINS * rhoBins);
	const cos = new Float32Array(THETA_BINS);
	const sin = new Float32Array(THETA_BINS);
	for (let t = 0; t < THETA_BINS; t++) {
		cos[t] = Math.cos((t * Math.PI) / THETA_BINS);
		sin[t] = Math.sin((t * Math.PI) / THETA_BINS);
	}
	const SPREAD = 3;
	for (let y = 0; y < H; y++) {
		for (let x = 0; x < W; x++) {
			const i = y * W + x;
			if (!edges[i]) continue;
			let phi = Math.atan2(grad.gy[i]!, grad.gx[i]!);
			if (phi < 0) phi += Math.PI;
			const t0 = Math.round((phi * THETA_BINS) / Math.PI);
			for (let dt = -SPREAD; dt <= SPREAD; dt++) {
				const t = (((t0 + dt) % THETA_BINS) + THETA_BINS) % THETA_BINS;
				const rho = Math.round(x * cos[t]! + y * sin[t]!) + rhoMax;
				acc[t * rhoBins + rho]! += 1;
			}
		}
	}

	const minVotes = 0.1 * Math.min(W, H);
	const peaks: Line[] = [];
	const TW = 2;
	const RW = 3;
	for (let t = 0; t < THETA_BINS; t++) {
		for (let r = 0; r < rhoBins; r++) {
			const v = acc[t * rhoBins + r]!;
			if (v < minVotes) continue;
			let isMax = true;
			for (let dt = -TW; dt <= TW && isMax; dt++) {
				const tt = t + dt;
				if (tt < 0 || tt >= THETA_BINS) continue;
				for (let dr = -RW; dr <= RW; dr++) {
					const rr = r + dr;
					if (rr < 0 || rr >= rhoBins || (dt === 0 && dr === 0)) continue;
					const u = acc[tt * rhoBins + rr]!;
					if (u > v || (u === v && (dt < 0 || (dt === 0 && dr < 0)))) {
						isMax = false;
						break;
					}
				}
			}
			if (isMax) {
				const theta = (t * Math.PI) / THETA_BINS;
				peaks.push({ theta, nx: cos[t]!, ny: sin[t]!, rho: r - rhoMax, votes: v });
			}
		}
	}
	peaks.sort((a, b) => b.votes - a.votes);
	// Page edges are the strongest lines, or the outermost lines in their
	// direction (text rows run parallel to the top and bottom edges and can
	// outvote a faint edge). Keep both kinds.
	const picked = new Set(peaks.slice(0, 18));
	const cx = W / 2;
	const cy = H / 2;
	const offset = (l: Line) => l.nx * cx + l.ny * cy - l.rho;
	for (let bucket = 0; bucket < 18; bucket++) {
		const center = ((bucket + 0.5) * Math.PI) / 18;
		const near = peaks.filter(
			(p) => p.votes >= 1.5 * minVotes && angleBetween(p, { ...p, theta: center }) < Math.PI / 18
		);
		if (!near.length) continue;
		// Signed offset from the centre, oriented consistently within the bucket.
		const ref = { nx: Math.cos(center), ny: Math.sin(center) };
		const signed = (l: Line) => offset(l) * (l.nx * ref.nx + l.ny * ref.ny < 0 ? -1 : 1);
		near.sort((p, q) => signed(p) - signed(q));
		picked.add(near[0]!);
		picked.add(near[near.length - 1]!);
	}
	// Remove near-duplicates, including the wrap-around at theta = 0 / 180 degrees.
	const lines: Line[] = [];
	for (const p of [...picked].sort((a, b) => b.votes - a.votes)) {
		const dup = lines.some((l) => {
			const sameDir = angleBetween(l, p) < (5 * Math.PI) / 180;
			if (!sameDir) return false;
			const flip = l.nx * p.nx + l.ny * p.ny < 0 ? -1 : 1;
			return Math.abs(l.rho - flip * p.rho) < 4;
		});
		if (!dup) lines.push(p);
	}
	return lines;
}

function borderLines(W: number, H: number): Line[] {
	return [
		{ nx: 1, ny: 0, rho: 0, theta: 0, votes: 0 },
		{ nx: 1, ny: 0, rho: W - 1, theta: 0, votes: 0 },
		{ nx: 0, ny: 1, rho: 0, theta: Math.PI / 2, votes: 0 },
		{ nx: 0, ny: 1, rho: H - 1, theta: Math.PI / 2, votes: 0 }
	];
}

/** Undirected angle between two lines, 0 to pi/2. */
function angleBetween(a: Line, b: Line): number {
	const d = Math.abs(a.theta - b.theta) % Math.PI;
	return Math.min(d, Math.PI - d);
}

function intersectLines(a: Line, b: Line): Point | null {
	const det = a.nx * b.ny - a.ny * b.nx;
	if (Math.abs(det) < 1e-6) return null;
	return {
		x: (a.rho * b.ny - a.ny * b.rho) / det,
		y: (a.nx * b.rho - a.rho * b.nx) / det
	};
}

function quadsFromLines(lines: Line[], ctx: Ctx): Quad[] {
	const { W, H } = ctx;
	const minSep = 0.12 * Math.min(W, H);
	const cx = W / 2;
	const cy = H / 2;
	const pairs: [Line, Line][] = [];
	for (let i = 0; i < lines.length; i++) {
		for (let j = i + 1; j < lines.length; j++) {
			const a = lines[i]!;
			const b = lines[j]!;
			if (angleBetween(a, b) > (32 * Math.PI) / 180) continue;
			// Separation measured through the image centre.
			const da = a.nx * cx + a.ny * cy - a.rho;
			const db = b.nx * cx + b.ny * cy - b.rho;
			const flip = a.nx * b.nx + a.ny * b.ny < 0 ? -1 : 1;
			if (Math.abs(da - flip * db) < minSep) continue;
			pairs.push([a, b]);
		}
	}
	const quads: Quad[] = [];
	for (let i = 0; i < pairs.length; i++) {
		for (let j = i + 1; j < pairs.length; j++) {
			const [a1, a2] = pairs[i]!;
			const [b1, b2] = pairs[j]!;
			if (a1 === b1 || a1 === b2 || a2 === b1 || a2 === b2) continue;
			if (angleBetween(a1, b1) < (40 * Math.PI) / 180) continue;
			const pts = [
				intersectLines(a1, b1),
				intersectLines(a1, b2),
				intersectLines(a2, b2),
				intersectLines(a2, b1)
			];
			if (pts.some((p) => !p)) continue;
			const q = orderQuad(pts as Point[]);
			if (plausible(q, ctx)) quads.push(q);
		}
	}
	return quads;
}

function plausible(q: Quad, ctx: Ctx): boolean {
	const { W, H } = ctx;
	if (!isConvex(q)) return false;
	const mx = 0.15 * W;
	const my = 0.15 * H;
	if (q.some((p) => p.x < -mx || p.x > W + mx || p.y < -my || p.y > H + my)) return false;
	if (Math.abs(polygonArea(q)) < 0.04 * W * H) return false;
	const minSide = 0.1 * Math.min(W, H);
	for (let i = 0; i < 4; i++) {
		const a = q[i]!;
		const b = q[(i + 1) % 4]!;
		const c = q[(i + 2) % 4]!;
		if (Math.hypot(b.x - a.x, b.y - a.y) < minSide) return false;
		const v1 = { x: a.x - b.x, y: a.y - b.y };
		const v2 = { x: c.x - b.x, y: c.y - b.y };
		const cos = (v1.x * v2.x + v1.y * v2.y) / (Math.hypot(v1.x, v1.y) * Math.hypot(v2.x, v2.y));
		const angle = (Math.acos(Math.max(-1, Math.min(1, cos))) * 180) / Math.PI;
		if (angle < 35 || angle > 145) return false;
	}
	return true;
}

// ---------------------------------------------------------------- paper region

/** Outline of the largest bright, low-colour region, simplified to four corners. */
function regionQuad(img: RGBAImage, ctx: Ctx): Quad | null {
	const { W, H } = ctx;
	const n = W * H;
	const paper = new Uint8Array(n);
	const hist = new Float64Array(256);
	for (let i = 0; i < n; i++) {
		const r = img.data[i * 4]!;
		const g = img.data[i * 4 + 1]!;
		const b = img.data[i * 4 + 2]!;
		const max = Math.max(r, g, b);
		const min = Math.min(r, g, b);
		const sat = max ? (max - min) / max : 0;
		const v = Math.round(max * (1 - sat));
		paper[i] = v;
		hist[v]!++;
	}
	const t = otsu(hist, n);
	let mask = new Uint8Array(n);
	for (let i = 0; i < n; i++) mask[i] = paper[i]! > t ? 1 : 0;
	mask = morph(morph(mask, W, H, 2, true), W, H, 2, false); // close small gaps
	mask = morph(morph(mask, W, H, 2, false), W, H, 2, true); // drop specks

	const label = new Int32Array(n).fill(-1);
	let bestId = -1;
	let bestSize = 0;
	const sizes: number[] = [];
	const queue = new Int32Array(n);
	for (let s = 0; s < n; s++) {
		if (!mask[s] || label[s] !== -1) continue;
		const id = sizes.length;
		let head = 0;
		let tail = 0;
		queue[tail++] = s;
		label[s] = id;
		let size = 0;
		while (head < tail) {
			const i = queue[head++]!;
			size++;
			const x = i % W;
			const nb = [x > 0 ? i - 1 : -1, x < W - 1 ? i + 1 : -1, i - W, i + W];
			for (const k of nb) {
				if (k < 0 || k >= n || !mask[k] || label[k] !== -1) continue;
				label[k] = id;
				queue[tail++] = k;
			}
		}
		sizes.push(size);
		if (size > bestSize && size < 0.95 * n) {
			bestSize = size;
			bestId = id;
		}
	}
	if (bestId < 0 || bestSize < 0.04 * n) return null;

	const pts: Point[] = [];
	for (let y = 0; y < H; y++) {
		let lo = -1;
		let hi = -1;
		for (let x = 0; x < W; x++) {
			if (label[y * W + x] === bestId) {
				if (lo < 0) lo = x;
				hi = x;
			}
		}
		if (lo >= 0) pts.push({ x: lo, y }, { x: hi + 1, y });
	}
	const hull = convexHull(pts);
	const four = simplifyToFour(hull);
	if (!four) return null;
	const q = orderQuad(four);
	return plausible(q, ctx) ? q : null;
}

function otsu(hist: Float64Array, total: number): number {
	let sum = 0;
	for (let i = 0; i < 256; i++) sum += i * hist[i]!;
	let sumB = 0;
	let wB = 0;
	let best = 0;
	let t = 127;
	for (let i = 0; i < 256; i++) {
		wB += hist[i]!;
		if (!wB) continue;
		const wF = total - wB;
		if (!wF) break;
		sumB += i * hist[i]!;
		const mB = sumB / wB;
		const mF = (sum - sumB) / wF;
		const between = wB * wF * (mB - mF) ** 2;
		if (between > best) {
			best = between;
			t = i;
		}
	}
	return t;
}

/** Square-window dilation (grow = true) or erosion. */
function morph(
	m: Uint8Array,
	W: number,
	H: number,
	r: number,
	grow: boolean
): Uint8Array<ArrayBuffer> {
	const tmp = new Uint8Array(m.length);
	const out = new Uint8Array(m.length);
	const want = grow ? 1 : 0;
	for (let y = 0; y < H; y++) {
		for (let x = 0; x < W; x++) {
			let v = 1 - want;
			for (let d = -r; d <= r; d++) {
				const xx = x + d;
				if (xx < 0 || xx >= W) continue;
				if (m[y * W + xx] === want) {
					v = want;
					break;
				}
			}
			tmp[y * W + x] = v;
		}
	}
	for (let y = 0; y < H; y++) {
		for (let x = 0; x < W; x++) {
			let v = 1 - want;
			for (let d = -r; d <= r; d++) {
				const yy = y + d;
				if (yy < 0 || yy >= H) continue;
				if (tmp[yy * W + x] === want) {
					v = want;
					break;
				}
			}
			out[y * W + x] = v;
		}
	}
	return out;
}

function convexHull(points: Point[]): Point[] {
	const pts = [...points].sort((a, b) => a.x - b.x || a.y - b.y);
	if (pts.length < 3) return pts;
	const cross = (o: Point, a: Point, b: Point) =>
		(a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
	const lower: Point[] = [];
	for (const p of pts) {
		while (lower.length >= 2 && cross(lower.at(-2)!, lower.at(-1)!, p) <= 0) lower.pop();
		lower.push(p);
	}
	const upper: Point[] = [];
	for (const p of pts.reverse()) {
		while (upper.length >= 2 && cross(upper.at(-2)!, upper.at(-1)!, p) <= 0) upper.pop();
		upper.push(p);
	}
	return lower.slice(0, -1).concat(upper.slice(0, -1));
}

/**
 * Reduces a convex polygon to the four vertices that keep the most area,
 * removing one vertex at a time (the one whose removal loses the least area).
 */
function simplifyToFour(hull: Point[]): Point[] | null {
	const pts = [...hull];
	if (pts.length < 4) return null;
	while (pts.length > 4) {
		let bestI = 0;
		let bestLoss = Infinity;
		for (let i = 0; i < pts.length; i++) {
			const a = pts[(i - 1 + pts.length) % pts.length]!;
			const b = pts[i]!;
			const c = pts[(i + 1) % pts.length]!;
			const loss = Math.abs((b.x - a.x) * (c.y - a.y) - (b.y - a.y) * (c.x - a.x));
			if (loss < bestLoss) {
				bestLoss = loss;
				bestI = i;
			}
		}
		pts.splice(bestI, 1);
	}
	return pts;
}

// ---------------------------------------------------------------- scoring

interface SideStats {
	/** Signed gradient across the side at each in-frame sample (positive = brighter inside). */
	values: number[];
	/**
	 * Mean brightness 8-20 px inside minus 8-20 px outside. Far enough out that a
	 * row of text (paper on one side, ink on the other) doesn't count: beyond a
	 * text row there is more paper, beyond a page edge there is the table.
	 */
	contrast: number;
	/** Fraction of the side beyond the photo's edge. */
	outside: number;
}

function sideStats(a: Point, b: Point, inward: Point, ctx: Ctx, quick: boolean): SideStats {
	const { W, H, grad, gray } = ctx;
	const len = Math.hypot(b.x - a.x, b.y - a.y);
	const n = quick ? 16 : Math.max(12, Math.min(80, Math.round(len / 4)));
	const values: number[] = [];
	let contrast = 0;
	let contrastN = 0;
	for (let k = 0; k < n; k++) {
		const t = 0.06 + (0.88 * k) / (n - 1);
		const sx = a.x + (b.x - a.x) * t;
		const sy = a.y + (b.y - a.y) * t;
		// A side running along the photo's border (page cut off by the frame) has no edge to find.
		if (sx < 3 || sy < 3 || sx > W - 4 || sy > H - 4) continue;
		let best = 0;
		for (let d = -3; d <= 3; d++) {
			const x = Math.round(sx + inward.x * d);
			const y = Math.round(sy + inward.y * d);
			if (x < 0 || y < 0 || x >= W || y >= H) continue;
			const i = y * W + x;
			const v = grad.gx[i]! * inward.x + grad.gy[i]! * inward.y;
			if (Math.abs(v) > Math.abs(best)) best = v;
		}
		values.push(best);
		let inSum = 0;
		let outSum = 0;
		let bandN = 0;
		for (const d of [8, 11, 14, 17, 20]) {
			const ix = Math.round(sx + inward.x * d);
			const iy = Math.round(sy + inward.y * d);
			const ox = Math.round(sx - inward.x * d);
			const oy = Math.round(sy - inward.y * d);
			if (ix < 0 || iy < 0 || ix >= W || iy >= H || ox < 0 || oy < 0 || ox >= W || oy >= H) {
				continue;
			}
			inSum += gray.data[iy * W + ix]!;
			outSum += gray.data[oy * W + ox]!;
			bandN++;
		}
		if (bandN) {
			contrast += (inSum - outSum) / bandN;
			contrastN++;
		}
	}
	return {
		values,
		contrast: contrastN ? contrast / contrastN : 0,
		outside: 1 - values.length / n
	};
}

function scoreQuad(q: Quad, ctx: Ctx, quick = false): number {
	const cx = (q[0].x + q[1].x + q[2].x + q[3].x) / 4;
	const cy = (q[0].y + q[1].y + q[2].y + q[3].y) / 4;
	const stats: SideStats[] = [];
	for (let i = 0; i < 4; i++) {
		const a = q[i]!;
		const b = q[(i + 1) % 4]!;
		const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
		let nx = -(b.y - a.y) / len;
		let ny = (b.x - a.x) / len;
		// Point the normal towards the quad's centre.
		const mx = (a.x + b.x) / 2;
		const my = (a.y + b.y) / 2;
		if (nx * (cx - mx) + ny * (cy - my) < 0) {
			nx = -nx;
			ny = -ny;
		}
		stats.push(sideStats(a, b, { x: nx, y: ny }, ctx, quick));
	}
	// A page is either brighter or darker than its surroundings on every side.
	// Text rows alternate dark-light and so cancel out; real page edges don't.
	let total = 0;
	for (const s of stats) for (const v of s.values) total += v;
	const sign = total >= 0 ? 1 : -1;
	const sides = stats.map((s) => {
		if (!s.values.length) return 0.5;
		let covered = 0;
		let strength = 0;
		for (const v of s.values) {
			const sv = sign * v;
			if (sv > ctx.floor) covered++;
			strength += Math.min(1, Math.max(0, sv) / ctx.high);
		}
		const support = 0.65 * (covered / s.values.length) + 0.35 * (strength / s.values.length);
		// A page edge separates paper from something else; a row of text has paper on both
		// sides further out. Crisp edges without that change keep only a third of their weight.
		const beyond = Math.min(1, Math.max(0, (sign * s.contrast) / 25));
		const inside = support * (0.35 + 0.65 * beyond);
		// Parts of a side beyond the photo's edge count as neutral, not as missing.
		return inside * (1 - s.outside) + 0.5 * s.outside;
	});
	const mean = sides.reduce((a, v) => a + v, 0) / 4;
	const min = Math.min(...sides);
	// Sides with no measurable contrast because they run out of the frame count as neutral.
	const consistent =
		stats.reduce(
			(n, s) => n + (s.outside > 0.6 ? 0.5 : Math.min(1, Math.max(0, (sign * s.contrast) / 25))),
			0
		) / 4;
	const areaFrac = Math.abs(polygonArea(q)) / (ctx.W * ctx.H);
	return (
		0.38 * mean +
		0.17 * min +
		0.12 * Math.sqrt(areaFrac) +
		0.25 * consistent +
		0.08 * (sign > 0 ? 1 : 0)
	);
}

// ---------------------------------------------------------------- refinement

/** Fits each side to the edge pixels around it and re-intersects the sides. */
function refineQuad(q: Quad, ctx: Ctx): Quad | null {
	let cur = q;
	for (const band of [5, 2.5]) {
		const lines: Line[] = [];
		for (let i = 0; i < 4; i++) {
			const fitted = fitSide(cur[i]!, cur[(i + 1) % 4]!, band, ctx);
			if (!fitted) return null;
			lines.push(fitted);
		}
		const pts = [0, 1, 2, 3].map((i) => intersectLines(lines[(i + 3) % 4]!, lines[i]!));
		if (pts.some((p) => !p)) return null;
		const next = orderQuad(pts as Point[]);
		if (!plausible(next, ctx)) return null;
		cur = next;
	}
	return cur;
}

function fitSide(a: Point, b: Point, band: number, ctx: Ctx): Line | null {
	const { W, H, grad, faint: edges } = ctx;
	const len = Math.hypot(b.x - a.x, b.y - a.y);
	const ux = (b.x - a.x) / len;
	const uy = (b.y - a.y) / len;
	const nx = -uy;
	const ny = ux;
	const minX = Math.max(0, Math.floor(Math.min(a.x, b.x) - band - 1));
	const maxX = Math.min(W - 1, Math.ceil(Math.max(a.x, b.x) + band + 1));
	const minY = Math.max(0, Math.floor(Math.min(a.y, b.y) - band - 1));
	const maxY = Math.min(H - 1, Math.ceil(Math.max(a.y, b.y) + band + 1));
	let sw = 0;
	let sx = 0;
	let sy = 0;
	const pts: [number, number, number][] = [];
	for (let y = minY; y <= maxY; y++) {
		for (let x = minX; x <= maxX; x++) {
			const i = y * W + x;
			if (!edges[i]) continue;
			const along = (x - a.x) * ux + (y - a.y) * uy;
			if (along < 0.05 * len || along > 0.95 * len) continue;
			const across = (x - a.x) * nx + (y - a.y) * ny;
			if (Math.abs(across) > band) continue;
			const m = grad.mag[i]!;
			const cos = Math.abs(grad.gx[i]! * nx + grad.gy[i]! * ny) / (m || 1);
			if (cos < 0.94) continue;
			pts.push([x, y, m]);
			sw += m;
			sx += x * m;
			sy += y * m;
		}
	}
	if (pts.length < Math.max(8, 0.15 * len)) return null;
	const mx = sx / sw;
	const my = sy / sw;
	let cxx = 0;
	let cxy = 0;
	let cyy = 0;
	for (const [x, y, m] of pts) {
		cxx += m * (x - mx) ** 2;
		cxy += m * (x - mx) * (y - my);
		cyy += m * (y - my) ** 2;
	}
	// Direction of least variance is the line's normal.
	const theta = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
	const dx = Math.cos(theta);
	const dy = Math.sin(theta);
	const lnx = -dy;
	const lny = dx;
	const lineTheta = Math.atan2(lny, lnx);
	return {
		nx: lnx,
		ny: lny,
		rho: lnx * mx + lny * my,
		theta: lineTheta < 0 ? lineTheta + Math.PI : lineTheta,
		votes: pts.length
	};
}

/**
 * Re-fits each corner from short pieces of its two sides. Curled pages have
 * bowed edges; a line fitted to the whole side misses the real corner.
 */
function refineCorners(q: Quad, ctx: Ctx): Quad {
	const diag = Math.hypot(q[2].x - q[0].x, q[2].y - q[0].y);
	const lerp = (a: Point, b: Point, t: number): Point => ({
		x: a.x + (b.x - a.x) * t,
		y: a.y + (b.y - a.y) * t
	});
	const out = [...q] as Quad;
	for (let i = 0; i < 4; i++) {
		const prev = q[(i + 3) % 4]!;
		const cur = q[i]!;
		const next = q[(i + 1) % 4]!;
		const l1 = fitSide(lerp(prev, cur, 0.75), cur, 3, ctx);
		const l2 = fitSide(cur, lerp(cur, next, 0.25), 3, ctx);
		if (!l1 || !l2) continue;
		const p = intersectLines(l1, l2);
		if (p && Math.hypot(p.x - cur.x, p.y - cur.y) < 0.05 * diag) out[i] = p;
	}
	return isConvex(out) && plausible(out, ctx) ? out : q;
}

/** Debug helper for the evaluation: per-side scores of a given quad (original pixels). */
export function explainQuad(img: RGBAImage, quad: Quad, workSize = 640) {
	const { image: small, scale } = downscale(img, workSize);
	const grad = colorGradient(small, 1.2);
	const high = Math.max(20, percentile(grad.mag, 0.9));
	const floor = Math.max(10, 2.5 * percentile(grad.mag, 0.5));
	const ctx: Ctx = {
		W: small.width,
		H: small.height,
		grad,
		gray: gaussianBlur(toGray(small), 1.5),
		faint: canny(grad, floor, floor),
		high,
		floor
	};
	const q = quad.map((p) => ({ x: p.x * scale, y: p.y * scale })) as Quad;
	return { score: scoreQuad(q, ctx), high, floor };
}

/** Debug helper: Hough lines on the working copy, plus the working scale. */
export function debugLines(img: RGBAImage, workSize = 640) {
	const { image: small, scale } = downscale(img, workSize);
	const grad = colorGradient(small, 1.2);
	const high = Math.max(20, percentile(grad.mag, 0.9));
	const floor = Math.max(10, 2.5 * percentile(grad.mag, 0.5));
	const ctx: Ctx = {
		W: small.width,
		H: small.height,
		grad,
		gray: gaussianBlur(toGray(small), 1.5),
		faint: canny(grad, floor, floor),
		high,
		floor
	};
	return { scale, lines: houghLines(ctx), quads: quadsFromLines(houghLines(ctx), ctx).length };
}
