import { describe, expect, it } from 'vitest';
import { enhance } from './enhance';
import { createRGBA, type RGBAImage } from './image';

const W = 800;
const H = 1100;
const SHADOW_X = 560;

type Kind = 'paper' | 'ink' | 'faint' | 'stamp';

/** A photographed page: warm paper, light falloff, a hard shadow on the right, text and a stamp. */
function testPage(): { img: RGBAImage; kind: (x: number, y: number) => Kind } {
	const kind = (x: number, y: number): Kind => {
		const row = Math.floor(y / 40);
		const inRow = y % 40 >= 14 && y % 40 < 20 && x > 60 && x < 740 && x % 23 < 17;
		if (x > 500 && x < 620 && y > 900 && y < 980) return 'stamp';
		if (inRow) return row % 3 === 2 ? 'faint' : 'ink';
		return 'paper';
	};
	const img = createRGBA(W, H);
	for (let y = 0; y < H; y++) {
		for (let x = 0; x < W; x++) {
			const k = kind(x, y);
			const [r, g, b] =
				k === 'ink'
					? [25, 25, 30]
					: k === 'faint'
						? [175, 170, 165]
						: k === 'stamp'
							? [200, 45, 45]
							: [236, 230, 218];
			const light = (0.75 + 0.25 * (1 - y / H)) * (x > SHADOW_X ? 0.58 : 1);
			const o = (y * W + x) * 4;
			img.data[o] = r * light;
			img.data[o + 1] = g * light;
			img.data[o + 2] = b * light;
			img.data[o + 3] = 255;
		}
	}
	return { img, kind };
}

function collect(
	out: RGBAImage,
	kind: (x: number, y: number) => Kind,
	want: Kind,
	side: 'lit' | 'shadow'
) {
	const vals: [number, number, number][] = [];
	for (let y = 2; y < H - 2; y++) {
		for (let x = 30; x < W - 30; x += 3) {
			if (side === 'lit' ? x > SHADOW_X - 20 : x < SHADOW_X + 20) continue;
			if (kind(x, y) !== want) continue;
			// Skip pixels at the edge of a stroke.
			if (
				kind(x - 2, y) !== want ||
				kind(x + 2, y) !== want ||
				kind(x, y - 2) !== want ||
				kind(x, y + 2) !== want
			)
				continue;
			const o = (y * W + x) * 4;
			vals.push([out.data[o]!, out.data[o + 1]!, out.data[o + 2]!]);
		}
	}
	return vals;
}

const mean = (v: [number, number, number][]) =>
	v.reduce((s, [r, g, b]) => s + (r + g + b) / 3, 0) / v.length;

describe('enhance', () => {
	const { img, kind } = testPage();

	it('colour: removes the shadow, whitens the paper, keeps ink and colour', () => {
		const out = enhance(img, 'color');
		expect(mean(collect(out, kind, 'paper', 'lit'))).toBeGreaterThan(245);
		expect(mean(collect(out, kind, 'paper', 'shadow'))).toBeGreaterThan(245);
		expect(mean(collect(out, kind, 'ink', 'lit'))).toBeLessThan(60);
		expect(mean(collect(out, kind, 'ink', 'shadow'))).toBeLessThan(60);
		const stamp = collect(out, kind, 'stamp', 'shadow');
		const r = stamp.reduce((s, p) => s + p[0], 0) / stamp.length;
		const g = stamp.reduce((s, p) => s + p[1], 0) / stamp.length;
		expect(r - g).toBeGreaterThan(80);
	});

	it('leaves no line along the edge of a hard shadow', () => {
		const out = enhance(img, 'color');
		// Paper just either side of the shadow edge, away from text.
		const band: number[] = [];
		for (let y = 2; y < H - 2; y++) {
			for (const dx of [-12, -8, -4, 4, 8, 12]) {
				const x = SHADOW_X + dx;
				if (kind(x, y) !== 'paper' || kind(x, y - 3) !== 'paper' || kind(x, y + 3) !== 'paper')
					continue;
				const o = (y * W + x) * 4;
				band.push((out.data[o]! + out.data[o + 1]! + out.data[o + 2]!) / 3);
			}
		}
		band.sort((a, b) => a - b);
		// Even the darkest tenth of the band stays close to white.
		expect(band[Math.floor(band.length * 0.1)]).toBeGreaterThan(225);
	});

	it('grayscale: neutral pixels, even paper', () => {
		const out = enhance(img, 'gray');
		for (let i = 0; i < out.data.length; i += 4 * 997) {
			expect(out.data[i]).toBe(out.data[i + 1]);
			expect(out.data[i + 1]).toBe(out.data[i + 2]);
		}
		expect(mean(collect(out, kind, 'paper', 'shadow'))).toBeGreaterThan(245);
	});

	it('black and white: pure black ink, pure white paper, faint text survives', () => {
		const out = enhance(img, 'bw');
		for (let i = 0; i < out.data.length; i += 4 * 101) expect([0, 255]).toContain(out.data[i]);
		for (const side of ['lit', 'shadow'] as const) {
			const paper = collect(out, kind, 'paper', side);
			expect(paper.filter(([v]) => v === 255).length / paper.length).toBeGreaterThan(0.99);
			const ink = collect(out, kind, 'ink', side);
			expect(ink.filter(([v]) => v === 0).length / ink.length).toBeGreaterThan(0.95);
			const faint = collect(out, kind, 'faint', side);
			expect(faint.filter(([v]) => v === 0).length / faint.length, `faint ${side}`).toBeGreaterThan(
				0.8
			);
		}
	});

	it('original leaves the page alone', () => {
		expect(enhance(img, 'original')).toBe(img);
	});
});
