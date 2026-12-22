/**
 * Deterministic synthetic "photos of a page" with exact ground-truth corners.
 * Used for unit tests and the CI part of the edge-detection evaluation. Real
 * photos are still the benchmark that counts; these catch regressions.
 */
import { type CameraPose, projectPage } from './camera';
import { type Point, type Quad, applyHomography, homography } from './geometry';
import { type RGBAImage, createRGBA } from './image';

export type Background = 'dark-wood' | 'light-wood' | 'cloth' | 'white-table' | 'dark' | 'desk';
export type Content = 'text' | 'form' | 'receipt';

export interface SyntheticSpec {
	id: string;
	seed: number;
	width: number;
	height: number;
	page: { w: number; h: number };
	pose: Omit<CameraPose, 'width' | 'height'>;
	background: Background;
	content: Content;
	/** Hard shadow strength 0-1 (0 = none). */
	shadow?: number;
	/** Soft lighting falloff 0-1. */
	falloff?: number;
	/** Overall brightness multiplier (low light < 1). */
	exposure?: number;
	/** Bow of the bottom edge as a fraction of page height. */
	curl?: number;
	noise?: number;
	blur?: number;
	tags: string[];
}

export function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

export function renderSynthetic(spec: SyntheticSpec): { image: RGBAImage; quad: Quad } {
	const { width: W, height: H, page } = spec;
	const rnd = mulberry32(spec.seed);
	const quad = projectPage(page.w, page.h, { ...spec.pose, width: W, height: H });
	const toPage = homography(quad, [
		{ x: 0, y: 0 },
		{ x: page.w, y: 0 },
		{ x: page.w, y: page.h },
		{ x: 0, y: page.h }
	]);

	const content = makeContent(spec.content, page, rnd);
	const bg = makeBackground(spec.background, W, H, rnd);
	const shadow = spec.shadow ? makeShadow(W, H, rnd) : null;
	const exposure = spec.exposure ?? 1;
	const falloff = spec.falloff ?? 0;
	const curl = (spec.curl ?? 0) * page.h;
	const noise = spec.noise ?? 2;
	const lightDir = rnd() * Math.PI * 2;

	const img = createRGBA(W, H);
	const d = img.data;
	for (let y = 0; y < H; y++) {
		for (let x = 0; x < W; x++) {
			const p = applyHomography(toPage, { x: x + 0.5, y: y + 0.5 });
			const bow = curl * Math.sin((Math.PI * Math.min(Math.max(p.x, 0), page.w)) / page.w);
			let r: number;
			let g: number;
			let b: number;
			if (p.x >= 0 && p.x <= page.w && p.y >= 0 && p.y <= page.h + bow) {
				const ink = content(p.x, p.y);
				const paper = 236 + (rnd() - 0.5) * 6;
				const v = paper * (1 - ink) + 28 * ink;
				r = v * 1.0;
				g = v * 0.995;
				b = v * 0.97;
			} else {
				[r, g, b] = bg(x, y);
			}
			// Light falls off across the frame; a hand or phone casts a hard shadow.
			const lx = (x / W - 0.5) * Math.cos(lightDir) + (y / H - 0.5) * Math.sin(lightDir);
			let light = exposure * (1 - falloff * (lx + 0.5) * 0.6);
			if (shadow?.(x, y)) light *= 1 - (spec.shadow ?? 0) * 0.5;
			const n = (rnd() - 0.5) * 2 * noise;
			const o = (y * W + x) * 4;
			d[o] = r * light + n;
			d[o + 1] = g * light + n;
			d[o + 2] = b * light + n;
			d[o + 3] = 255;
		}
	}
	if (spec.blur) boxBlurInPlace(img, Math.round(spec.blur));
	return { image: img, quad };
}

function makeContent(kind: Content, page: { w: number; h: number }, rnd: () => number) {
	const lines: { y: number; x0: number; x1: number; h: number }[] = [];
	const rules: { y: number; x0: number; x1: number }[] = [];
	const boxes: { x: number; y: number; w: number; h: number }[] = [];
	const m = page.w * 0.1;
	if (kind === 'receipt') {
		for (let y = page.h * 0.05; y < page.h * 0.95; y += 3.2) {
			if (rnd() < 0.8) {
				lines.push({ y, x0: page.w * 0.08, x1: page.w * (0.5 + rnd() * 0.42), h: 1.4 });
			}
		}
		rules.push({ y: page.h * 0.3, x0: page.w * 0.05, x1: page.w * 0.95 });
	} else {
		lines.push({ y: page.h * 0.08, x0: m, x1: page.w * 0.6, h: page.h * 0.025 });
		for (let y = page.h * 0.16; y < page.h * 0.9; y += page.h * 0.022) {
			if (rnd() < 0.85)
				lines.push({ y, x0: m, x1: page.w - m - rnd() * page.w * 0.3, h: page.h * 0.008 });
		}
		if (kind === 'form') {
			for (let i = 0; i < 6; i++) {
				const y = page.h * (0.3 + i * 0.09);
				rules.push({ y, x0: m, x1: page.w - m });
			}
			boxes.push({ x: page.w * 0.55, y: page.h * 0.72, w: page.w * 0.35, h: page.h * 0.15 });
		}
	}
	return (u: number, v: number): number => {
		for (const r of rules) if (Math.abs(v - r.y) < 0.35 && u > r.x0 && u < r.x1) return 0.85;
		for (const bx of boxes) {
			const onX =
				(Math.abs(u - bx.x) < 0.4 || Math.abs(u - bx.x - bx.w) < 0.4) &&
				v > bx.y &&
				v < bx.y + bx.h;
			const onY =
				(Math.abs(v - bx.y) < 0.4 || Math.abs(v - bx.y - bx.h) < 0.4) &&
				u > bx.x &&
				u < bx.x + bx.w;
			if (onX || onY) return 0.85;
		}
		for (const l of lines) {
			if (v > l.y && v < l.y + l.h && u > l.x0 && u < l.x1) {
				// Gaps between "words".
				return Math.sin(u * 1.7) > -0.6 ? 0.9 : 0;
			}
		}
		return 0;
	};
}

function makeBackground(kind: Background, W: number, H: number, rnd: () => number) {
	const phase = rnd() * 100;
	const tint = rnd();
	// A table edge or keyboard-like rectangle: long straight lines that are not the page.
	const edgeY = H * (0.1 + rnd() * 0.15);
	const deskX = W * (0.75 + rnd() * 0.1);
	return (x: number, y: number): [number, number, number] => {
		const n = (rnd() - 0.5) * 8;
		switch (kind) {
			case 'dark-wood': {
				const g = 55 + 18 * Math.sin(x / 23 + Math.sin(y / 70 + phase) * 3) + n;
				return [g * 1.3, g * 0.9, g * 0.65];
			}
			case 'light-wood': {
				const g = 170 + 22 * Math.sin(x / 31 + Math.sin(y / 90 + phase) * 2.5) + n;
				return [g * 1.05, g * 0.88, g * 0.66];
			}
			case 'cloth': {
				const g = 90 + 25 * Math.sin(x / 2.5) * Math.sin(y / 2.5) + n * 2;
				return [g * (0.7 + tint * 0.3), g * 0.8, g * (1.2 - tint * 0.3)];
			}
			case 'white-table': {
				const g = 214 + n;
				return [g, g, g * 0.98];
			}
			case 'dark': {
				const g = 34 + n;
				return [g, g, g * 1.05];
			}
			case 'desk': {
				if (y < edgeY) return [190 + n, 195 + n, 200 + n];
				if (x > deskX) return [40 + n, 40 + n, 45 + n];
				const g = 120 + n;
				return [g, g * 0.95, g * 0.85];
			}
		}
	};
}

/** A random half-plane shadow, like a hand or phone between lamp and page. */
function makeShadow(W: number, H: number, rnd: () => number) {
	const a: Point = { x: rnd() * W, y: 0 };
	const b: Point = { x: rnd() * W, y: H };
	const side = rnd() < 0.5 ? 1 : -1;
	return (x: number, y: number) => side * ((b.x - a.x) * (y - a.y) - (b.y - a.y) * (x - a.x)) > 0;
}

function boxBlurInPlace(img: RGBAImage, r: number): void {
	if (r < 1) return;
	const { width: W, height: H, data } = img;
	const tmp = new Float32Array(W * H * 4);
	for (let pass = 0; pass < 2; pass++) {
		for (let y = 0; y < H; y++) {
			for (let x = 0; x < W; x++) {
				for (let c = 0; c < 3; c++) {
					let s = 0;
					let n = 0;
					for (let k = -r; k <= r; k++) {
						const xx = pass === 0 ? x + k : x;
						const yy = pass === 0 ? y : y + k;
						if (xx < 0 || yy < 0 || xx >= W || yy >= H) continue;
						s += data[(yy * W + xx) * 4 + c]!;
						n++;
					}
					tmp[(y * W + x) * 4 + c] = s / n;
				}
			}
		}
		for (let i = 0; i < W * H * 4; i++) if (i % 4 !== 3) data[i] = tmp[i]!;
	}
}

/** The fixed synthetic test set: 36 photos covering the PROJECT.md cases. */
export function syntheticSet(): SyntheticSpec[] {
	const rnd = mulberry32(20261213);
	const pick = <T>(xs: T[]) => xs[Math.floor(rnd() * xs.length)]!;
	const A4 = { w: 210, h: 297 };
	const LETTER = { w: 215.9, h: 279.4 };
	const specs: SyntheticSpec[] = [];
	const add = (tags: string[], over: Partial<SyntheticSpec>) => {
		const i = specs.length;
		const portrait = rnd() < 0.5;
		specs.push({
			id: `syn-${String(i + 1).padStart(2, '0')}-${tags[0]}`,
			seed: 1000 + i,
			width: portrait ? 1200 : 1600,
			height: portrait ? 1600 : 1200,
			page: pick([A4, LETTER]),
			pose: {
				rx: (rnd() - 0.5) * 50,
				ry: (rnd() - 0.5) * 40,
				rz: (rnd() - 0.5) * 24,
				distance: 420 + rnd() * 120,
				focal: portrait ? 1350 : 1300,
				shiftX: (rnd() - 0.5) * 0.1,
				shiftY: (rnd() - 0.5) * 0.1
			},
			background: pick<Background>(['dark-wood', 'light-wood', 'cloth', 'dark', 'desk']),
			content: pick<Content>(['text', 'form']),
			noise: 3,
			blur: 1,
			tags,
			...over
		});
	};
	for (let i = 0; i < 6; i++) add(['dark-table'], { background: pick(['dark-wood', 'dark']) });
	for (let i = 0; i < 6; i++) add(['shadow'], { shadow: 0.6 + rnd() * 0.3, falloff: 0.4 });
	for (let i = 0; i < 4; i++) add(['curled'], { curl: 0.015 + rnd() * 0.02 });
	for (let i = 0; i < 4; i++) {
		add(['receipt'], {
			page: { w: 80, h: 160 + rnd() * 200 },
			content: 'receipt',
			background: pick(['dark-wood', 'cloth', 'dark', 'light-wood'])
		});
	}
	for (let i = 0; i < 4; i++) {
		add(['landscape'], { page: { w: 297, h: 210 }, width: 1600, height: 1200 });
	}
	for (let i = 0; i < 4; i++) add(['low-light'], { exposure: 0.35 + rnd() * 0.15, noise: 9 });
	for (let i = 0; i < 4; i++) add(['white-table'], { background: 'white-table', falloff: 0.3 });
	for (let i = 0; i < 4; i++) add(['busy-desk'], { background: 'desk', content: 'form' });
	return specs;
}
