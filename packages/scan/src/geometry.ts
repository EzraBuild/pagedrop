/** Points, quads, homographies and the accuracy metrics used by the evaluation. */

export interface Point {
	x: number;
	y: number;
}

/** Corners in order: top-left, top-right, bottom-right, bottom-left. */
export type Quad = [Point, Point, Point, Point];

/** 3x3 homography, row-major, h[8] = 1. */
export type Homography = [number, number, number, number, number, number, number, number, number];

export const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** Signed area (positive for clockwise in image coordinates, y down). */
export function polygonArea(pts: Point[]): number {
	let s = 0;
	for (let i = 0; i < pts.length; i++) {
		const a = pts[i]!;
		const b = pts[(i + 1) % pts.length]!;
		s += a.x * b.y - b.x * a.y;
	}
	return s / 2;
}

export function isConvex(q: Quad): boolean {
	let sign = 0;
	for (let i = 0; i < 4; i++) {
		const a = q[i]!;
		const b = q[(i + 1) % 4]!;
		const c = q[(i + 2) % 4]!;
		const cross = (b.x - a.x) * (c.y - b.y) - (b.y - a.y) * (c.x - b.x);
		if (Math.abs(cross) < 1e-9) return false;
		const s = Math.sign(cross);
		if (sign === 0) sign = s;
		else if (s !== sign) return false;
	}
	return true;
}

/** Orders four points as TL, TR, BR, BL (clockwise from the top-left in image space). */
export function orderQuad(points: Point[]): Quad {
	if (points.length !== 4) throw new Error('A quad needs four points');
	const cx = points.reduce((s, p) => s + p.x, 0) / 4;
	const cy = points.reduce((s, p) => s + p.y, 0) / 4;
	const sorted = [...points].sort(
		(a, b) => Math.atan2(a.y - cy, a.x - cx) - Math.atan2(b.y - cy, b.x - cx)
	);
	// atan2 order starts at the left (-pi) and goes clockwise in y-down space: TL is the
	// point with the smallest x + y.
	let start = 0;
	for (let i = 1; i < 4; i++) {
		if (sorted[i]!.x + sorted[i]!.y < sorted[start]!.x + sorted[start]!.y) start = i;
	}
	return [0, 1, 2, 3].map((k) => sorted[(start + k) % 4]!) as Quad;
}

/** Solves for the homography mapping src[i] -> dst[i]. */
export function homography(src: Quad, dst: Quad): Homography {
	const A: number[][] = [];
	const b: number[] = [];
	for (let i = 0; i < 4; i++) {
		const { x, y } = src[i]!;
		const { x: u, y: v } = dst[i]!;
		A.push([x, y, 1, 0, 0, 0, -u * x, -u * y]);
		b.push(u);
		A.push([0, 0, 0, x, y, 1, -v * x, -v * y]);
		b.push(v);
	}
	const h = solve(A, b);
	return [h[0]!, h[1]!, h[2]!, h[3]!, h[4]!, h[5]!, h[6]!, h[7]!, 1];
}

export function applyHomography(h: Homography, p: Point): Point {
	const w = h[6] * p.x + h[7] * p.y + h[8];
	return { x: (h[0] * p.x + h[1] * p.y + h[2]) / w, y: (h[3] * p.x + h[4] * p.y + h[5]) / w };
}

/** Gaussian elimination with partial pivoting. */
function solve(A: number[][], b: number[]): number[] {
	const n = b.length;
	const M = A.map((row, i) => [...row, b[i]!]);
	for (let c = 0; c < n; c++) {
		let p = c;
		for (let r = c + 1; r < n; r++) if (Math.abs(M[r]![c]!) > Math.abs(M[p]![c]!)) p = r;
		if (Math.abs(M[p]![c]!) < 1e-12) throw new Error('Degenerate quad');
		[M[c], M[p]] = [M[p]!, M[c]!];
		for (let r = 0; r < n; r++) {
			if (r === c) continue;
			const f = M[r]![c]! / M[c]![c]!;
			if (f === 0) continue;
			for (let k = c; k <= n; k++) M[r]![k]! -= f * M[c]![k]!;
		}
	}
	return M.map((row, i) => row[n]! / row[i]!);
}

/** Area of intersection over union of two convex quads (Sutherland-Hodgman clipping). */
export function quadIoU(a: Quad, b: Quad): number {
	const inter = Math.abs(polygonArea(clip(a, b)));
	const union = Math.abs(polygonArea(a)) + Math.abs(polygonArea(b)) - inter;
	return union > 0 ? inter / union : 0;
}

function clip(subject: Point[], clipPoly: Point[]): Point[] {
	const ccw = polygonArea(clipPoly) < 0;
	let out = subject;
	for (let i = 0; i < clipPoly.length && out.length; i++) {
		const a = clipPoly[i]!;
		const b = clipPoly[(i + 1) % clipPoly.length]!;
		const inside = (p: Point) => {
			const cross = (b.x - a.x) * (p.y - a.y) - (b.y - a.y) * (p.x - a.x);
			return ccw ? cross <= 0 : cross >= 0;
		};
		const input = out;
		out = [];
		for (let j = 0; j < input.length; j++) {
			const p = input[j]!;
			const q = input[(j + 1) % input.length]!;
			const pin = inside(p);
			const qin = inside(q);
			if (pin) out.push(p);
			if (pin !== qin) out.push(intersect(p, q, a, b));
		}
	}
	return out;
}

function intersect(p: Point, q: Point, a: Point, b: Point): Point {
	const d = (p.x - q.x) * (a.y - b.y) - (p.y - q.y) * (a.x - b.x);
	const t = ((p.x - a.x) * (a.y - b.y) - (p.y - a.y) * (a.x - b.x)) / d;
	return { x: p.x + t * (q.x - p.x), y: p.y + t * (q.y - p.y) };
}

/** Largest corner distance between two quads, as a fraction of the reference quad's diagonal. */
export function cornerError(found: Quad, truth: Quad): number {
	const diag = Math.max(dist(truth[0], truth[2]), dist(truth[1], truth[3]));
	return Math.max(...found.map((p, i) => dist(p, truth[i]!))) / diag;
}

/**
 * Estimates the page's real width/height ratio from its photographed corners
 * (Zhang & He, "Whiteboard scanning and image enhancement", 2007). Falls back to
 * the average side lengths when the camera geometry is degenerate (near-frontal).
 * `center` is the image centre, assumed to be the principal point.
 */
export function estimateAspect(q: Quad, center: Point): number {
	const [tl, tr, br, bl] = q;
	const sidesW = (dist(tl, tr) + dist(bl, br)) / 2;
	const sidesH = (dist(tl, bl) + dist(tr, br)) / 2;
	const fallback = sidesW / sidesH;

	// Homogeneous corners with the principal point at the origin, ordered as in the
	// paper: m1 = TL, m2 = TR, m3 = BL, m4 = BR.
	const h = (p: Point) => [p.x - center.x, p.y - center.y, 1] as const;
	const m1 = h(tl);
	const m2 = h(tr);
	const m3 = h(bl);
	const m4 = h(br);
	const cross = (a: readonly number[], b: readonly number[]) => [
		a[1]! * b[2]! - a[2]! * b[1]!,
		a[2]! * b[0]! - a[0]! * b[2]!,
		a[0]! * b[1]! - a[1]! * b[0]!
	];
	const dot = (a: readonly number[], b: readonly number[]) =>
		a[0]! * b[0]! + a[1]! * b[1]! + a[2]! * b[2]!;
	const k2 = dot(cross(m1, m4), m3) / dot(cross(m2, m4), m3);
	const k3 = dot(cross(m1, m4), m2) / dot(cross(m3, m4), m2);
	const n2 = m2.map((v, i) => k2 * v - m1[i]!);
	const n3 = m3.map((v, i) => k3 * v - m1[i]!);
	const n21 = n2[0]!,
		n22 = n2[1]!,
		n23 = n2[2]!;
	const n31 = n3[0]!,
		n32 = n3[1]!,
		n33 = n3[2]!;
	const denom = n23 * n33;
	if (Math.abs(denom) < 1e-9) return fallback;
	const f2 = -(n21 * n31 + n22 * n32) / denom;
	if (!(f2 > 0) || !Number.isFinite(f2)) return fallback;
	const ratio = Math.sqrt(
		(n21 * n21 + n22 * n22 + f2 * n23 * n23) / (n31 * n31 + n32 * n32 + f2 * n33 * n33)
	);
	return Number.isFinite(ratio) && ratio > 0.05 && ratio < 20 ? ratio : fallback;
}
