/**
 * Paints one moment of the landing hero onto a canvas. The maths lives in
 * scene.ts; this file only turns it into hairlines and squares, in the
 * page's own colours, so it follows the light and dark themes.
 */
import {
	CELLS,
	COLS,
	H,
	HIT,
	type Pt,
	type Quad,
	type Rect,
	ROWS,
	W,
	WORDS,
	cellsAt,
	linkPath,
	makeCells,
	photoQuad,
	qrRect,
	sceneAt,
	screen,
	standBase,
	uprightRect,
	viewfinder,
	MONITOR_CENTER,
	MONITOR_SIDE
} from './scene.js';

export interface Palette {
	fg: string;
	line: string;
	lineStrong: string;
	/** For thin accent lines: readable on the background. */
	accent: string;
	/** For accent fills: the bright highlighter green. */
	accentFill: string;
	dark: boolean;
	/** Strength of the soft light behind the props (--stage-glow), 0 for none. */
	glow: number;
}

export function readPalette(el: Element): Palette {
	const cs = getComputedStyle(el);
	const v = (name: string) => cs.getPropertyValue(name).trim();
	return {
		fg: v('--fg'),
		line: v('--line'),
		lineStrong: v('--line-strong'),
		accent: v('--accent'),
		accentFill: v('--accent-fill'),
		dark: document.documentElement.dataset.theme !== 'light',
		glow: Number.parseFloat(v('--stage-glow')) || 0
	};
}

/** How strongly a page cell shows against the background, from its lightness. */
function tone(L: number, dark: boolean): number {
	return dark ? 0.08 + 0.84 * L : 0.08 + 0.8 * (1 - L);
}

/** Trails: where each cell was a moment ago. */
const TRAIL = 0.045;

export interface Pointer {
	x: number;
	y: number;
	/** How strongly the pointer pushes cells away, 0 to 1. */
	k: number;
}

export class Painter {
	private ctx: CanvasRenderingContext2D;
	private now = makeCells();
	private before = makeCells();
	private ox = new Float32Array(CELLS);
	private oy = new Float32Array(CELLS);
	private scale = 1;
	private dpr = 1;

	constructor(private canvas: HTMLCanvasElement) {
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new Error('Canvas 2D is not available.');
		this.ctx = ctx;
	}

	/** Matches the canvas's pixels to its size on screen. */
	resize(cssWidth: number, dpr: number): void {
		this.dpr = Math.min(dpr, 2);
		this.scale = cssWidth / W;
		this.canvas.width = Math.round(cssWidth * this.dpr);
		this.canvas.height = Math.round(((cssWidth * H) / W) * this.dpr);
	}

	draw(t: number, pal: Palette, pointer: Pointer | null = null): void {
		const { ctx } = this;
		ctx.setTransform(1, 0, 0, 1, 0, 0);
		ctx.globalAlpha = 1;
		ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
		const k = this.scale * this.dpr;
		ctx.setTransform(k, 0, 0, k, 0, 0);
		/** One CSS pixel, in drawing units. */
		const px = 1 / this.scale;
		ctx.lineWidth = px;

		const sc = sceneAt(t);

		if (pal.glow > 0) {
			const g = ctx.createRadialGradient(sc.glow.x, sc.glow.y, 0, sc.glow.x, sc.glow.y, 230);
			g.addColorStop(0, `rgb(255 255 255 / ${pal.glow})`);
			g.addColorStop(1, 'rgb(255 255 255 / 0)');
			ctx.fillStyle = g;
			ctx.fillRect(0, 0, W, H);
		}

		// The dotted path from phone to PC.
		if (sc.link > 0) {
			const [a, c, b] = linkPath();
			ctx.globalAlpha = sc.link;
			ctx.strokeStyle = pal.lineStrong;
			ctx.setLineDash([2 * px, 4 * px]);
			ctx.beginPath();
			ctx.moveTo(a.x, a.y);
			ctx.quadraticCurveTo(c.x, c.y, b.x, b.y);
			ctx.stroke();
			ctx.setLineDash([]);
		}

		// The wire down to the card, and the pulse that runs up it.
		if (sc.wire.a > 0) {
			ctx.globalAlpha = sc.wire.a;
			ctx.strokeStyle = pal.lineStrong;
			ctx.setLineDash([2 * px, 3 * px]);
			ctx.beginPath();
			ctx.moveTo(sc.wire.x, sc.wire.y0);
			ctx.lineTo(sc.wire.x, H);
			ctx.stroke();
			ctx.setLineDash([]);
			if (sc.wire.pulseA > 0) {
				ctx.globalAlpha = sc.wire.pulseA;
				ctx.fillStyle = pal.fg;
				ctx.fillRect(sc.wire.x - 2 * px, sc.wire.pulse - 4 * px, 4 * px, 8 * px);
			}
		}

		this.monitor(sc.monitor.r, sc.monitor.a, pal, px);
		this.phone(sc.phone.r, sc.phone.a, pal);

		// The cells, with short trails while they fly.
		cellsAt(t, this.now, sc);
		cellsAt(t - TRAIL, this.before);
		const { x, y, s, a, L, q, acc } = this.now;
		const push = pointer && pointer.k > 0 ? pointer : null;
		const { ox, oy } = this;
		ox.fill(0);
		oy.fill(0);
		if (push) {
			for (let i = 0; i < CELLS; i++) {
				const dx = x[i]! - push.x;
				const dy = y[i]! - push.y;
				const d = Math.hypot(dx, dy);
				if (d > 0.01 && d < 56) {
					const f = (1 - d / 56) ** 2 * 16 * push.k;
					ox[i] = (dx / d) * f;
					oy[i] = (dy / d) * f;
				}
			}
		}
		ctx.strokeStyle = pal.fg;
		for (let i = 0; i < CELLS; i++) {
			if (a[i]! < 0.02) continue;
			const bx = this.before.x[i]!;
			const by = this.before.y[i]!;
			if (Math.hypot(x[i]! - bx, y[i]! - by) < 5) continue;
			ctx.globalAlpha = 0.22 * a[i]!;
			ctx.beginPath();
			ctx.moveTo(bx + ox[i]!, by + oy[i]!);
			ctx.lineTo(x[i]! + ox[i]!, y[i]! + oy[i]!);
			ctx.stroke();
		}
		ctx.fillStyle = pal.fg;
		for (let i = 0; i < CELLS; i++) {
			const t1 = tone(L[i]!, pal.dark);
			const alpha = a[i]! * (t1 + (0.9 - t1) * q[i]!);
			if (alpha < 0.01) continue;
			ctx.globalAlpha = alpha;
			const h = s[i]! / 2;
			ctx.fillRect(x[i]! - h + ox[i]!, y[i]! - h + oy[i]!, s[i]!, s[i]!);
		}
		ctx.fillStyle = pal.accentFill;
		for (let i = 0; i < CELLS; i++) {
			const v = acc[i]! * a[i]!;
			if (v < 0.01) continue;
			ctx.globalAlpha = v;
			const h = s[i]! / 2;
			ctx.fillRect(x[i]! - h + ox[i]!, y[i]! - h + oy[i]!, s[i]!, s[i]!);
		}

		// The line that reads the code.
		if (sc.scan.a > 0) this.readLine(qrRect(MONITOR_CENTER), sc.scan.y, sc.scan.a, pal, px);

		// Corner marks closing in on the page, then its outline.
		if (sc.brackets.a > 0) {
			const v = viewfinder(sc.phone.r);
			const from: Quad = [
				{ x: v.x + 6, y: v.y + 6 },
				{ x: v.x + v.w - 6, y: v.y + 6 },
				{ x: v.x + v.w - 6, y: v.y + v.h - 6 },
				{ x: v.x + 6, y: v.y + v.h - 6 }
			];
			const to = photoQuad(sc.phone.r);
			ctx.globalAlpha = sc.brackets.a * sc.phone.a;
			ctx.strokeStyle = pal.accent;
			ctx.lineWidth = 1.5 * px;
			const arms: Pt[] = [
				{ x: 1, y: 1 },
				{ x: -1, y: 1 },
				{ x: -1, y: -1 },
				{ x: 1, y: -1 }
			];
			for (let c = 0; c < 4; c++) {
				const p = {
					x: from[c]!.x + (to[c]!.x - from[c]!.x) * sc.brackets.k,
					y: from[c]!.y + (to[c]!.y - from[c]!.y) * sc.brackets.k
				};
				const arm = 9;
				ctx.beginPath();
				ctx.moveTo(p.x + arms[c]!.x * arm, p.y);
				ctx.lineTo(p.x, p.y);
				ctx.lineTo(p.x, p.y + arms[c]!.y * arm);
				ctx.stroke();
			}
			ctx.lineWidth = px;
			if (sc.outline > 0) {
				ctx.globalAlpha = sc.outline * sc.phone.a * 0.8;
				ctx.beginPath();
				ctx.moveTo(to[0].x, to[0].y);
				for (const c of [to[1], to[2], to[3]]) ctx.lineTo(c.x, c.y);
				ctx.closePath();
				ctx.stroke();
			}
		}

		// The line that reads the text, and the box round the search hit.
		const page = uprightRect(MONITOR_SIDE);
		if (sc.ocr.a > 0) this.readLine(page, sc.ocr.y, sc.ocr.a, pal, px);
		if (sc.hit > 0) {
			const w = WORDS[HIT]!;
			const cw = page.w / COLS;
			const ch = page.h / ROWS;
			ctx.globalAlpha = sc.hit;
			ctx.strokeStyle = pal.accent;
			ctx.strokeRect(
				page.x + w.c0 * cw - 2,
				page.y + w.row * ch - 2,
				(w.c1 - w.c0 + 1) * cw + 4,
				ch + 4
			);
		}
		ctx.globalAlpha = 1;
	}

	private readLine(r: Rect, y: number, a: number, pal: Palette, px: number): void {
		const { ctx } = this;
		ctx.globalAlpha = a * 0.1;
		ctx.fillStyle = pal.accentFill;
		ctx.fillRect(r.x - 8, y - 16, r.w + 16, 16);
		ctx.globalAlpha = a;
		ctx.strokeStyle = pal.accent;
		ctx.lineWidth = 1.5 * px;
		ctx.beginPath();
		ctx.moveTo(r.x - 8, y);
		ctx.lineTo(r.x + r.w + 8, y);
		ctx.stroke();
		ctx.lineWidth = px;
	}

	private monitor(r: Rect, a: number, pal: Palette, px: number): void {
		if (a <= 0) return;
		const { ctx } = this;
		ctx.globalAlpha = a;
		ctx.strokeStyle = pal.lineStrong;
		ctx.strokeRect(r.x, r.y, r.w, r.h);
		const s = screen(r);
		ctx.strokeStyle = pal.line;
		ctx.strokeRect(s.x, s.y, s.w, s.h);
		const cx = r.x + r.w / 2;
		const base = standBase(r);
		const half = (r.w / 320) * 44;
		ctx.strokeStyle = pal.lineStrong;
		ctx.beginPath();
		ctx.moveTo(cx, r.y + r.h);
		ctx.lineTo(cx, base);
		ctx.moveTo(cx - half, base);
		ctx.lineTo(cx + half, base);
		ctx.stroke();
		// Small tick marks along the top of the bezel, like a ruler.
		ctx.strokeStyle = pal.line;
		ctx.beginPath();
		for (let i = 1; i < 8; i++) {
			const x = r.x + (r.w * i) / 8;
			ctx.moveTo(x, r.y);
			ctx.lineTo(x, r.y + 6 * px);
		}
		ctx.stroke();
	}

	private phone(r: Rect, a: number, pal: Palette): void {
		if (a <= 0) return;
		const { ctx } = this;
		const s = r.w / 160;
		ctx.globalAlpha = a;
		ctx.strokeStyle = pal.lineStrong;
		ctx.beginPath();
		ctx.roundRect(r.x, r.y, r.w, r.h, 18 * s);
		ctx.stroke();
		const v = viewfinder(r);
		ctx.strokeStyle = pal.line;
		ctx.strokeRect(v.x, v.y, v.w, v.h);
		ctx.beginPath();
		ctx.moveTo(r.x + r.w / 2 - 14 * s, r.y + 12 * s);
		ctx.lineTo(r.x + r.w / 2 + 14 * s, r.y + 12 * s);
		ctx.stroke();
		ctx.strokeStyle = pal.lineStrong;
		ctx.beginPath();
		ctx.arc(r.x + r.w / 2, r.y + r.h - 12 * s, 6 * s, 0, Math.PI * 2);
		ctx.stroke();
	}
}
