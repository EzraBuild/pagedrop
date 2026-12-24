/**
 * The landing hero's animation as pure maths: where every pixel cell is, and
 * what the stage shows, at any moment of the loop. No DOM here: draw.ts paints
 * a frame and Stage.svelte runs the clock.
 *
 * The story, in five steps:
 * 1. Pair: a code assembles on the PC screen and a scan line reads it.
 * 2. Scan: its cells fly into a tilted page in the phone's viewfinder, and
 *    corner marks lock onto the page's four corners.
 * 3. Drop: the page streams to the PC as pixels, row by row.
 * 4. Straighten: on the PC the tilted page snaps upright (a real perspective
 *    transform, like the app's) and its shadow evens out.
 * 5. Search: the text lines are read and a search hit lights up.
 * Then everything dissolves into dust and the loop starts again.
 *
 * Everything is a function of time, so any moment can be drawn directly:
 * jumping to a step, or showing a finished step without motion.
 */

/** The drawing space. The canvas scales it to its size. */
export const W = 560;
export const H = 370;

/** The page is a grid of cells in A4 proportions; the code is 25 × 25. */
export const COLS = 20;
export const ROWS = 28;
const QR = 25;
/** One cell per module of the code. The page uses the first COLS × ROWS. */
export const CELLS = QR * QR;
const PAGE = COLS * ROWS;

export interface Pt {
	x: number;
	y: number;
}
export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}
/** Corners in order: top left, top right, bottom right, bottom left. */
export type Quad = readonly [Pt, Pt, Pt, Pt];

export const STEPS = [
	{ label: 'Pair', start: 0 },
	{ label: 'Scan', start: 4.2 },
	{ label: 'Drop', start: 8.4 },
	{ label: 'Straighten', start: 12.6 },
	{ label: 'Search', start: 16.8 }
] as const;
/** Length of the loop, in seconds. */
export const LOOP = 22.8;
/** When the finished page dissolves back into dust. */
const OUTRO = 21.6;

const S = STEPS.map((s) => s.start);

export function wrap(t: number): number {
	const r = t % LOOP;
	return r < 0 ? r + LOOP : r;
}

/** Which step is playing at time t. */
export function stepAt(t: number): number {
	const u = wrap(t);
	for (let i = STEPS.length - 1; i > 0; i--) if (u >= S[i]!) return i;
	return 0;
}

function stepEnd(i: number): number {
	return i + 1 < STEPS.length ? S[i + 1]! : LOOP;
}

/** How far through its step time t is, from 0 to 1. */
export function stepProgress(t: number): number {
	const u = wrap(t);
	const i = stepAt(u);
	return (u - S[i]!) / (stepEnd(i) - S[i]!);
}

/** A moment when step i has finished and holds still: what reduced motion shows. */
export function stepDone(i: number): number {
	return i === STEPS.length - 1 ? OUTRO - 0.3 : stepEnd(i) - 0.3;
}

// ---------------------------------------------------------------- easing

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
/** 0 before a, 1 after b, linear between. */
export const ramp = (u: number, a: number, b: number) => clamp01((u - a) / (b - a));
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
const easeOut = (k: number) => 1 - (1 - k) ** 3;
const easeIn = (k: number) => k * k * k;
const easeInOut = (k: number) => (k < 0.5 ? 4 * k * k * k : 1 - (-2 * k + 2) ** 3 / 2);
const smoothstep = (a: number, b: number, v: number) => {
	const k = clamp01((v - a) / (b - a));
	return k * k * (3 - 2 * k);
};

function lerpRect(a: Rect, b: Rect, k: number): Rect {
	return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k), w: lerp(a.w, b.w, k), h: lerp(a.h, b.h, k) };
}

// ---------------------------------------------------------------- geometry

/**
 * The perspective transform that takes the unit square onto a quad
 * (Heckbert, "Fundamentals of Texture Mapping", 1989): (0,0) to the top left
 * corner, (1,0) top right, (1,1) bottom right, (0,1) bottom left.
 */
export function squareToQuad(q: Quad): (u: number, v: number) => Pt {
	const [p0, p1, p2, p3] = q;
	const sx = p0.x - p1.x + p2.x - p3.x;
	const sy = p0.y - p1.y + p2.y - p3.y;
	let g = 0;
	let h = 0;
	if (Math.abs(sx) > 1e-9 || Math.abs(sy) > 1e-9) {
		const dx1 = p1.x - p2.x;
		const dx2 = p3.x - p2.x;
		const dy1 = p1.y - p2.y;
		const dy2 = p3.y - p2.y;
		const den = dx1 * dy2 - dx2 * dy1;
		g = (sx * dy2 - dx2 * sy) / den;
		h = (dx1 * sy - sx * dy1) / den;
	}
	const a = p1.x - p0.x + g * p1.x;
	const b = p3.x - p0.x + h * p3.x;
	const d = p1.y - p0.y + g * p1.y;
	const e = p3.y - p0.y + h * p3.y;
	return (u, v) => {
		const w = g * u + h * v + 1;
		return { x: (a * u + b * v + p0.x) / w, y: (d * u + e * v + p0.y) / w };
	};
}

/** A quad given in a rect's own 0–1 coordinates, placed in that rect. */
function place(n: Quad, r: Rect): Quad {
	return n.map((p) => ({ x: r.x + p.x * r.w, y: r.y + p.y * r.h })) as unknown as Quad;
}

/** Bezier from a to b through a control point pushed sideways by `bend` × the distance. */
function curve(a: Pt, b: Pt, k: number, bend: number): Pt {
	const mx = (a.x + b.x) / 2;
	const my = (a.y + b.y) / 2;
	const cx = mx - (b.y - a.y) * bend;
	const cy = my + (b.x - a.x) * bend;
	const j = 1 - k;
	return {
		x: j * j * a.x + 2 * j * k * cx + k * k * b.x,
		y: j * j * a.y + 2 * j * k * cy + k * k * b.y
	};
}

// ---------------------------------------------------------------- the props

/** The PC: in the middle for the code, to the right once the phone is there too. */
export const MONITOR_CENTER: Rect = { x: 120, y: 34, w: 320, h: 210 };
export const MONITOR_SIDE: Rect = { x: 232, y: 70, w: 290, h: 190 };
/** The phone: in the middle while it scans, to the left while it sends. */
export const PHONE_CENTER: Rect = { x: 200, y: 18, w: 160, h: 320 };
export const PHONE_SIDE: Rect = { x: 44, y: 96, w: 116, h: 232 };

/** The monitor's screen, inside its bezel. */
export function screen(m: Rect): Rect {
	return { x: m.x + 8, y: m.y + 8, w: m.w - 16, h: m.h - 16 };
}
/** Bottom of the monitor's stand. */
export function standBase(m: Rect): number {
	return m.y + m.h + 18;
}
/** The phone's camera view, inside its frame. */
export function viewfinder(p: Rect): Rect {
	const s = p.w / 160;
	return { x: p.x + 8 * s, y: p.y + 24 * s, w: p.w - 16 * s, h: p.h - 48 * s };
}
/** The code, centred on the monitor's screen. */
export function qrRect(m: Rect): Rect {
	const s = screen(m);
	const size = s.h * 0.8;
	return { x: s.x + (s.w - size) / 2, y: s.y + (s.h - size) / 2, w: size, h: size };
}
/** The page as the camera sees it: tilted away, so its top edge is shorter. */
const PHOTO: Quad = [
	{ x: 0.24, y: 0.2 },
	{ x: 0.8, y: 0.17 },
	{ x: 0.9, y: 0.8 },
	{ x: 0.12, y: 0.84 }
];
export function photoQuad(p: Rect): Quad {
	return place(PHOTO, viewfinder(p));
}
/** The photo as it lands on the PC, still tilted, before straightening. */
const LANDED: Quad = [
	{ x: 0.32, y: 0.1 },
	{ x: 0.66, y: 0.05 },
	{ x: 0.71, y: 0.92 },
	{ x: 0.29, y: 0.96 }
];
export function landedQuad(m: Rect): Quad {
	return place(LANDED, screen(m));
}
/** The straightened page: upright, in A4 proportions, centred on the screen. */
export function uprightRect(m: Rect): Rect {
	const s = screen(m);
	const h = s.h * 0.86;
	const w = (h * COLS) / ROWS;
	return { x: s.x + (s.w - w) / 2, y: s.y + (s.h - h) / 2, w, h };
}
/** Where the phone's page travels to the PC: the centre of each screen, arching over. */
export function linkPath(): [Pt, Pt, Pt] {
	const v = viewfinder(PHONE_SIDE);
	const s = screen(MONITOR_SIDE);
	return [
		{ x: v.x + v.w / 2, y: v.y + v.h / 2 },
		{ x: 240, y: 20 },
		{ x: s.x + s.w / 2, y: s.y + s.h / 2 }
	];
}

// ---------------------------------------------------------------- the page and the code

/** Small seeded random numbers, so every visit (and every test) draws the same page. */
function mulberry32(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

const rand = mulberry32(20261224);

function shuffle<T>(a: T[]): T[] {
	for (let i = a.length - 1; i > 0; i--) {
		const j = Math.floor(rand() * (i + 1));
		[a[i], a[j]] = [a[j]!, a[i]!];
	}
	return a;
}

export interface Word {
	row: number;
	c0: number;
	c1: number;
}

/** The page's text: a heading and paragraphs of words, as ink cells. */
function makePage(): { ink: Uint8Array; words: Word[] } {
	const ink = new Uint8Array(PAGE);
	const words: Word[] = [];
	const mark = (row: number, c0: number, c1: number) => {
		for (let c = c0; c <= c1; c++) ink[row * COLS + c] = 1;
		words.push({ row, c0, c1 });
	};
	mark(2, 2, 8);
	mark(2, 10, 12);
	const lines = [5, 7, 9, 11, 15, 17, 19, 21, 23, 25];
	const lastOfParagraph = new Set([11, 25]);
	for (const row of lines) {
		const end = lastOfParagraph.has(row) ? 9 + Math.floor(rand() * 4) : COLS - 2;
		let c = 2;
		for (;;) {
			const len = 2 + Math.floor(rand() * 4);
			if (c + len > end) break;
			mark(row, c, c + len - 1);
			c += len + 1;
		}
	}
	return { ink, words };
}

const page = makePage();
export const INK = page.ink;
export const WORDS: readonly Word[] = page.words;
/** The word the search finds: on the second paragraph's first line. */
export const HIT = WORDS.findIndex((w) => w.row === 15 && w.c0 > 2);

/**
 * A pattern that looks like a QR code (finder squares, timing lines, an
 * alignment square) but carries no valid data, so a phone pointed at the
 * landing page doesn't try to open anything.
 */
function makeCode(): Uint8Array {
	const on = new Uint8Array(QR * QR);
	const set = (c: number, r: number, v: number) => (on[r * QR + c] = v);
	// A finder or alignment square: dark edge, light ring, dark core.
	const square = (c0: number, r0: number, n: number) => {
		for (let r = 0; r < n; r++)
			for (let c = 0; c < n; c++) {
				const ring = Math.min(r, c, n - 1 - r, n - 1 - c);
				set(c0 + c, r0 + r, ring === 1 ? 0 : 1);
			}
	};
	for (let r = 0; r < QR; r++) for (let c = 0; c < QR; c++) if (rand() < 0.5) set(c, r, 1);
	// Quiet rows and columns around the finder squares.
	for (let i = 0; i < 8; i++) {
		for (const [c, r] of [
			[7, i],
			[i, 7],
			[QR - 8, i],
			[QR - 1 - i, 7],
			[7, QR - 1 - i],
			[i, QR - 8]
		] as const)
			set(c, r, 0);
	}
	for (let i = 8; i < QR - 8; i++) {
		set(i, 6, i % 2 === 0 ? 1 : 0);
		set(6, i, i % 2 === 0 ? 1 : 0);
	}
	square(0, 0, 7);
	square(QR - 7, 0, 7);
	square(0, QR - 7, 7);
	square(16, 16, 5);
	return on;
}

const CODE = makeCode();

// Each cell has one module of the code and, for the first PAGE cells, one cell
// of the page. Dark modules come first, so every visible module becomes part
// of the page; the cells left over sit on light modules and never show.
const darkModules: number[] = [];
const lightModules: number[] = [];
for (let m = 0; m < CELLS; m++) (CODE[m] ? darkModules : lightModules).push(m);
const order = [...shuffle(darkModules), ...shuffle(lightModules)];
const pagePerm = shuffle(Array.from({ length: PAGE }, (_, i) => i));

/** Module of the code for each cell. */
export const MOD = Uint16Array.from(order);
/** Cell of the page for each cell, or -1 for the leftovers. */
export const PG = Int16Array.from({ length: CELLS }, (_, i) => (i < PAGE ? pagePerm[i]! : -1));
/** Is this cell's module dark? */
export const ON = Uint8Array.from(MOD, (m) => CODE[m]!);

const NOISE = Float32Array.from({ length: CELLS }, () => rand());
const J1 = Float32Array.from({ length: CELLS }, () => rand());
const J2 = Float32Array.from({ length: CELLS }, () => rand());
const J3 = Float32Array.from({ length: CELLS }, () => rand());
/** Where the cells drift as dust: anywhere above the card under the stage. */
const DUST_X = Float32Array.from({ length: CELLS }, () => 12 + rand() * (W - 24));
const DUST_Y = Float32Array.from({ length: CELLS }, () => 10 + rand() * (H - 30));

const colOf = (p: number) => p % COLS;
const rowOf = (p: number) => (p / COLS) | 0;

/** How light a page cell is in the photo: paper or ink, darker towards a corner shadow. */
function photoL(p: number, i: number): number {
	const u = (colOf(p) + 0.5) / COLS;
	const v = (rowOf(p) + 0.5) / ROWS;
	const shade = 1 - 0.5 * smoothstep(0.55, 1.4, u * 0.7 + v * 0.8);
	return (INK[p] ? 0.2 : 0.86 * (0.9 + 0.1 * NOISE[i]!)) * shade;
}
/** How light a page cell is once cleaned: white paper, black ink. */
function cleanL(p: number, i: number): number {
	return INK[p] ? 0.1 : 0.93 + 0.07 * NOISE[i]!;
}

/** When each cell finishes its trip to the PC, in seconds into the drop step. */
const dropStart = (p: number, i: number) => 0.6 + 1.9 * (rowOf(p) / (ROWS - 1)) + 0.3 * J1[i]!;
const DROP_TRIP = 0.9;
/** When the last cell lands on the PC, in seconds into the drop step. */
export const DROP_DONE = Math.max(
	...Array.from(PG, (p, i) => (p < 0 ? 0 : dropStart(p, i) + DROP_TRIP))
);

// ---------------------------------------------------------------- the scene at a moment

export interface Device {
	r: Rect;
	/** Opacity, 0 to 1. */
	a: number;
}

export interface Scene {
	u: number;
	step: number;
	monitor: Device;
	phone: Device;
	/** The dotted path from phone to PC. */
	link: number;
	/** The line that reads the code. */
	scan: { y: number; a: number };
	/** Corner marks: k goes from the viewfinder's corners (0) to the page's (1). */
	brackets: { k: number; a: number };
	/** The page's outline in the viewfinder, once found. */
	outline: number;
	/** The line that reads the text. */
	ocr: { y: number; a: number };
	/** The search hit. */
	hit: number;
	/** The "A4" label beside the straightened page. */
	a4: number;
	/** The dotted line from the device down to the card, and a pulse running up it. */
	wire: { x: number; y0: number; a: number; pulse: number; pulseA: number };
	/** Where the soft light behind the props sits. */
	glow: Pt;
}

/** When the card's command goes up the wire to the device, for each step (absolute). */
const PULSES = [1.7, 5.9, 9.0, 13.0, 17.0];

/** Opacity of the "A4" label beside the straightened page. */
function a4A(u: number): number {
	return ramp(u, S[3]! + 2.8, S[3]! + 3.0) * (1 - ramp(u, OUTRO, OUTRO + 0.3));
}

/** Opacity of the dotted path from phone to PC, and of its label. */
function linkA(u: number): number {
	return ramp(u, S[2]! + 0.4, S[2]! + 0.9) * (1 - ramp(u, OUTRO, OUTRO + 0.6));
}

export function sceneAt(t: number): Scene {
	const u = wrap(t);
	const step = stepAt(u);
	const out = 1 - ramp(u, OUTRO, OUTRO + 0.8);

	let monitor: Device;
	if (u < S[2]!)
		monitor = { r: MONITOR_CENTER, a: ramp(u, 0, 0.5) * (1 - ramp(u, S[1]!, S[1]! + 0.5)) };
	else monitor = { r: MONITOR_SIDE, a: ramp(u, S[2]!, S[2]! + 0.6) * out };

	let phoneRect: Rect;
	if (u < S[2]!) {
		const rise = (1 - easeOut(ramp(u, S[1]!, S[1]! + 0.6))) * 14;
		phoneRect = { ...PHONE_CENTER, y: PHONE_CENTER.y + rise };
	} else phoneRect = lerpRect(PHONE_CENTER, PHONE_SIDE, easeInOut(ramp(u, S[2]!, S[2]! + 0.6)));
	const phone: Device = {
		r: phoneRect,
		a: ramp(u, S[1]!, S[1]! + 0.6) * (1 - 0.6 * ramp(u, S[3]!, S[3]! + 0.6)) * out
	};

	const qr = qrRect(MONITOR_CENTER);
	const page = uprightRect(MONITOR_SIDE);

	// The wire runs from the device the step is about down to the card.
	const onPhone = step === 1;
	const dev = onPhone ? phone : monitor;
	const y0 = onPhone ? dev.r.y + dev.r.h : standBase(dev.r);
	const cx = dev.r.x + dev.r.w / 2;
	const p = PULSES[step]!;
	const pulse = ramp(u, p, p + 0.45);
	const wireA = dev.a * (1 - ramp(u, stepEnd(step) - 0.25, stepEnd(step)));
	// The light follows whichever device is showing.
	const mc = { x: monitor.r.x + monitor.r.w / 2, y: monitor.r.y + monitor.r.h / 2 };
	const pc = { x: phoneRect.x + phoneRect.w / 2, y: phoneRect.y + phoneRect.h / 2 };
	const sum = monitor.a + phone.a;
	const glow =
		sum > 0
			? {
					x: (mc.x * monitor.a + pc.x * phone.a) / sum,
					y: (mc.y * monitor.a + pc.y * phone.a) / sum
				}
			: mc;

	return {
		u,
		step,
		monitor,
		phone,
		link: linkA(u),
		scan: {
			y: qr.y + qr.h * easeInOut(ramp(u, 1.7, 2.9)),
			a: ramp(u, 1.6, 1.8) * (1 - ramp(u, 2.8, 3.0))
		},
		brackets: {
			k: easeInOut(ramp(u, 6.1, 6.9)),
			a: ramp(u, 5.9, 6.1) * (1 - ramp(u, S[2]!, S[2]! + 0.4))
		},
		outline: ramp(u, 6.9, 7.2) * (1 - ramp(u, S[2]!, S[2]! + 0.4)),
		ocr: {
			y: page.y + page.h * ramp(u, S[4]! + 0.3, S[4]! + 1.6),
			a: ramp(u, S[4]! + 0.2, S[4]! + 0.4) * (1 - ramp(u, S[4]! + 1.5, S[4]! + 1.7))
		},
		hit: ramp(u, S[4]! + 2.6, S[4]! + 2.8) * (1 - ramp(u, OUTRO, OUTRO + 0.3)),
		a4: a4A(u),
		wire: {
			x: cx,
			y0,
			a: wireA,
			pulse: H - (H - y0) * pulse,
			pulseA: pulse > 0 && pulse < 1 ? wireA : 0
		},
		glow
	};
}

// ---------------------------------------------------------------- the cells at a moment

export interface Cells {
	x: Float32Array;
	y: Float32Array;
	/** Side of the square. */
	s: Float32Array;
	/** Opacity, 0 to 1. */
	a: Float32Array;
	/** Lightness of a page cell: 1 white paper, 0 black ink. */
	L: Float32Array;
	/** How much the cell is a module of the code (drawn at full contrast) rather than page. */
	q: Float32Array;
	/** How much the cell lights up in the accent colour. */
	acc: Float32Array;
}

export function makeCells(): Cells {
	const f = () => new Float32Array(CELLS);
	return { x: f(), y: f(), s: f(), a: f(), L: f(), q: f(), acc: f() };
}

/** A grid cell's centre inside a quad, and its size there. */
function inQuad(map: (u: number, v: number) => Pt, p: number): { x: number; y: number; s: number } {
	const u = (colOf(p) + 0.5) / COLS;
	const v = (rowOf(p) + 0.5) / ROWS;
	const c = map(u, v);
	const r = map(u + 1 / COLS, v);
	const d = map(u, v + 1 / ROWS);
	const s = Math.min(Math.hypot(r.x - c.x, r.y - c.y), Math.hypot(d.x - c.x, d.y - c.y)) * 0.8;
	return { x: c.x, y: c.y, s };
}

function inRect(r: Rect, p: number): { x: number; y: number; s: number } {
	return {
		x: r.x + ((colOf(p) + 0.5) / COLS) * r.w,
		y: r.y + ((rowOf(p) + 0.5) / ROWS) * r.h,
		s: (r.w / COLS) * 0.8
	};
}

function inCode(r: Rect, i: number): { x: number; y: number; s: number } {
	const m = MOD[i]!;
	const k = r.w / QR;
	return { x: r.x + ((m % QR) + 0.5) * k, y: r.y + (((m / QR) | 0) + 0.5) * k, s: k * 0.8 };
}

/** Fills `out` with every cell at time t. */
export function cellsAt(t: number, out: Cells, sc: Scene = sceneAt(t)): void {
	const u = sc.u;
	const step = sc.step;
	const tau = u - S[step]!;
	const code = qrRect(MONITOR_CENTER);

	for (let i = 0; i < CELLS; i++) {
		const p = PG[i]!;
		const on = ON[i]!;
		let x: number;
		let y: number;
		let s: number;
		let a = 0;
		let L = 0;
		let q = 0;
		let acc = 0;

		if (step === 0) {
			// Dust gathers into the code; the scan line lights modules as it passes.
			const c = inCode(code, i);
			const d = 0.1 + J1[i]!;
			const k = easeOut(ramp(u, d, d + 0.9));
			const pt = curve({ x: DUST_X[i]!, y: DUST_Y[i]! }, c, k, (J2[i]! - 0.5) * 0.6);
			x = pt.x;
			y = pt.y;
			s = c.s;
			a = on ? k : 0;
			q = 1;
			if (on && sc.scan.a > 0) acc = Math.max(0, 1 - Math.abs(y - sc.scan.y) / 9) * sc.scan.a;
		} else if (p < 0) {
			// Leftover cells: invisible from here on.
			const c = inCode(code, i);
			x = c.x;
			y = c.y;
			s = c.s;
		} else if (step === 1) {
			// The code's cells fly into the photo in the viewfinder.
			const c = inCode(code, i);
			const f = inQuad(squareToQuad(photoQuad(sc.phone.r)), p);
			const d = 0.15 + 1.1 * J1[i]!;
			const k = easeInOut(ramp(tau, d, d + 1.0));
			const pt = curve(c, f, k, (J2[i]! - 0.5) * 0.7);
			x = pt.x;
			y = pt.y;
			s = lerp(c.s, f.s, k);
			a = lerp(on, 1, k);
			q = 1 - k;
			L = photoL(p, i);
		} else if (step === 2) {
			// Row by row, the photo streams over to the PC.
			const f = inQuad(squareToQuad(photoQuad(sc.phone.r)), p);
			const g = inQuad(squareToQuad(landedQuad(MONITOR_SIDE)), p);
			const d = dropStart(p, i);
			const k = easeInOut(ramp(tau, d, d + DROP_TRIP));
			const ctl = { x: (f.x + g.x) / 2 + (J2[i]! - 0.5) * 80, y: 14 + J3[i]! * 56 };
			const j = 1 - k;
			x = j * j * f.x + 2 * j * k * ctl.x + k * k * g.x;
			y = j * j * f.y + 2 * j * k * ctl.y + k * k * g.y;
			s = lerp(f.s, g.s, k);
			a = 1;
			L = photoL(p, i);
		} else if (step === 3) {
			// The tilted photo snaps upright, then its shadow evens out, left to right.
			const g = inQuad(squareToQuad(landedQuad(MONITOR_SIDE)), p);
			const r = inRect(uprightRect(MONITOR_SIDE), p);
			const d = 0.4 + 0.7 * (rowOf(p) / (ROWS - 1)) + 0.1 * J1[i]!;
			const k = easeInOut(ramp(tau, d, d + 0.9));
			x = lerp(g.x, r.x, k);
			y = lerp(g.y, r.y, k);
			s = lerp(g.s, r.s, k);
			a = 1;
			const e = 1.4 + 0.7 * (colOf(p) / (COLS - 1));
			L = lerp(photoL(p, i), cleanL(p, i), easeInOut(ramp(tau, e, e + 0.6)));
		} else {
			// Search: the text is read line by line, then the hit lights up. Then dust.
			const r = inRect(uprightRect(MONITOR_SIDE), p);
			L = cleanL(p, i);
			if (INK[p] && sc.ocr.a > 0)
				acc = Math.max(0, 1 - Math.abs(r.y - sc.ocr.y) / 8) * sc.ocr.a * 0.7;
			const w = WORDS[HIT]!;
			if (rowOf(p) === w.row && colOf(p) >= w.c0 && colOf(p) <= w.c1) acc = Math.max(acc, sc.hit);
			const d = 0.4 * J1[i]!;
			const k = easeIn(ramp(u - OUTRO, d, d + 0.7));
			const pt = curve(r, { x: DUST_X[i]!, y: DUST_Y[i]! }, k, (J2[i]! - 0.5) * 0.6);
			x = pt.x;
			y = pt.y;
			s = r.s;
			a = 1 - k;
			acc *= 1 - k;
		}

		// Curved paths can bulge past the edge: keep every cell on the canvas.
		const m = s / 2 + 1;
		out.x[i] = Math.min(Math.max(x, m), W - m);
		out.y[i] = Math.min(Math.max(y, m), H - m);
		out.s[i] = s;
		out.a[i] = a;
		out.L[i] = L;
		out.q[i] = q;
		out.acc[i] = acc;
	}
}

// ---------------------------------------------------------------- the card under the stage

interface Phase {
	from: number;
	text: string;
	typeFrom: number;
	typeTo: number;
	busyTo: number;
	busy: string;
	done: string;
}

/** What the card types for each step (times in seconds into the step). */
const CARD: readonly (readonly Phase[])[] = [
	[
		{
			from: 0,
			text: 'scan /p#q7Xk2Vf9mR4t',
			typeFrom: 0.5,
			typeTo: 1.6,
			busyTo: 2.9,
			busy: 'Reading',
			done: 'Paired'
		}
	],
	[
		{
			from: 0,
			text: 'find the page',
			typeFrom: 0.3,
			typeTo: 1.0,
			busyTo: 3.0,
			busy: 'Looking',
			done: '4 corners'
		}
	],
	[
		{
			from: 0,
			text: 'send it to the PC',
			typeFrom: 0.1,
			typeTo: 0.6,
			busyTo: DROP_DONE,
			busy: '',
			done: 'Arrived'
		}
	],
	[
		{
			from: 0,
			text: 'straighten + clean',
			typeFrom: 0.2,
			typeTo: 0.9,
			busyTo: 2.8,
			busy: 'Working',
			done: 'A4'
		}
	],
	[
		{
			from: 0,
			text: 'read the text',
			typeFrom: 0.05,
			typeTo: 0.5,
			busyTo: 1.6,
			busy: 'Reading',
			done: 'Read'
		},
		{
			from: 1.7,
			text: 'search invoice',
			typeFrom: 1.75,
			typeTo: 2.4,
			busyTo: 2.6,
			busy: 'Finding',
			done: '1 match'
		}
	]
];

/** The pill under the card, per step, and when it appears (seconds into the step). */
const NOTES: readonly ({ text: string; at: number; ready?: boolean } | null)[] = [
	{ text: 'The key stays after the #', at: 3.0 },
	null,
	null,
	{ text: 'Real shape · shadow removed', at: 2.9 },
	{ text: 'scan.pdf · searchable', at: 3.0, ready: true }
];

export interface Caption {
	step: number;
	/** The command, and how many of its characters are typed so far. */
	text: string;
	shown: number;
	/** Show the cursor: before and while typing. */
	caret: boolean;
	status: 'none' | 'busy' | 'done';
	statusText: string;
	note: string;
	noteA: number;
	ready: boolean;
	/** The "direct · encrypted" label over the path. */
	link: number;
	/** The "A4" label beside the straightened page. */
	a4: number;
}

function sent(tau: number): number {
	let n = 0;
	for (let i = 0; i < PAGE; i++) if (dropStart(PG[i]!, i) + DROP_TRIP <= tau) n++;
	return Math.round((100 * n) / PAGE);
}

export function captionAt(t: number): Caption {
	const u = wrap(t);
	const step = stepAt(u);
	const tau = u - S[step]!;
	const phases = CARD[step]!;
	let ph = phases[0]!;
	for (const p of phases) if (tau >= p.from) ph = p;
	const shown = Math.round(ph.text.length * ramp(tau, ph.typeFrom, ph.typeTo));
	const status = tau < ph.typeTo ? 'none' : tau < ph.busyTo ? 'busy' : 'done';
	let statusText = status === 'busy' ? ph.busy : status === 'done' ? ph.done : '';
	if (step === 2 && status === 'busy') statusText = `${sent(tau)}%`;
	const note = NOTES[step];
	const fade = 1 - ramp(u, OUTRO, OUTRO + 0.3);
	return {
		step,
		text: ph.text,
		shown,
		caret: shown < ph.text.length,
		status,
		statusText,
		note: note?.text ?? '',
		noteA: note ? ramp(tau, note.at, note.at + 0.25) * fade : 0,
		ready: note?.ready ?? false,
		link: linkA(u),
		a4: a4A(u)
	};
}
