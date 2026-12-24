<script lang="ts">
	/**
	 * The hero's page, small, for the closing section: its cells drift in and
	 * settle into a clean page with the search hit lit, the first time it
	 * comes into view. Reduced motion shows it settled.
	 */
	import { onMount } from 'svelte';
	import { readPalette } from './draw.js';
	import { COLS, HIT, INK, ROWS, WORDS } from './scene.js';

	const CELL = 6;
	const WIDTH = 220;
	const HEIGHT = 200;
	const X0 = (WIDTH - COLS * CELL) / 2;
	const Y0 = (HEIGHT - ROWS * CELL) / 2;
	const N = COLS * ROWS;

	let canvas: HTMLCanvasElement;

	/** Same seeded scatter on every visit. */
	function scatter(i: number, k: number): number {
		const v = Math.sin(i * 12.9898 + k * 78.233) * 43758.5453;
		return v - Math.floor(v);
	}

	onMount(() => {
		const ctx = canvas.getContext('2d');
		if (!ctx) return;
		const dpr = Math.min(devicePixelRatio, 2);
		canvas.width = WIDTH * dpr;
		canvas.height = HEIGHT * dpr;
		let pal = readPalette(canvas);
		const hit = WORDS[HIT]!;
		const delay = Float32Array.from({ length: N }, (_, i) => scatter(i, 3) * 0.6);
		const fromX = Float32Array.from({ length: N }, (_, i) => 4 + scatter(i, 1) * (WIDTH - 8));
		const fromY = Float32Array.from({ length: N }, (_, i) => 4 + scatter(i, 2) * (HEIGHT - 8));

		/** Draws the page with k from 0 (scattered) to 1 (settled). */
		const draw = (time: number) => {
			ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
			ctx.clearRect(0, 0, WIDTH, HEIGHT);
			ctx.strokeStyle = pal.line;
			ctx.lineWidth = 1;
			ctx.strokeRect(X0 - 7.5, Y0 - 7.5, COLS * CELL + 15, ROWS * CELL + 15);
			for (let i = 0; i < N; i++) {
				const k = Math.min(1, Math.max(0, (time - delay[i]!) / 0.9));
				const e = 1 - (1 - k) ** 3;
				const col = i % COLS;
				const row = (i / COLS) | 0;
				const x = fromX[i]! + (X0 + col * CELL + 0.6 - fromX[i]!) * e;
				const y = fromY[i]! + (Y0 + row * CELL + 0.6 - fromY[i]!) * e;
				const ink = INK[i] === 1;
				const lit = row === hit.row && col >= hit.c0 && col <= hit.c1;
				const tone = pal.dark ? (ink ? 0.18 : 0.86) : ink ? 0.78 : 0.12;
				ctx.globalAlpha = e * (lit ? 1 : tone);
				ctx.fillStyle = lit ? pal.accentFill : pal.fg;
				ctx.fillRect(x, y, CELL - 1.2, CELL - 1.2);
			}
			ctx.globalAlpha = 1;
		};

		let shown = matchMedia('(prefers-reduced-motion: reduce)').matches ? 2 : 0;
		draw(shown);
		let raf = 0;
		const seen = new IntersectionObserver((entries) => {
			if (!entries.at(-1)?.isIntersecting || shown > 0) return;
			seen.disconnect();
			let start = 0;
			const step = (ts: number) => {
				start ||= ts;
				shown = (ts - start) / 1000;
				draw(shown);
				if (shown < 1.6) raf = requestAnimationFrame(step);
			};
			raf = requestAnimationFrame(step);
		});
		seen.observe(canvas);
		const theme = new MutationObserver(() => {
			pal = readPalette(canvas);
			draw(shown);
		});
		theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });
		return () => {
			cancelAnimationFrame(raf);
			seen.disconnect();
			theme.disconnect();
		};
	});
</script>

<canvas
	bind:this={canvas}
	class="pixel-page"
	style:width="{WIDTH}px"
	style:height="{HEIGHT}px"
	aria-hidden="true"
	data-testid="pixel-page"
></canvas>

<style>
	.pixel-page {
		display: block;
		margin: 0 auto;
	}
</style>
