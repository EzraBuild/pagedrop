<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { type Quad, fullQuad, isConvex } from '@pagedrop/scan';
	import type { PcPage } from '#lib/pc/pages.svelte.js';

	let {
		page,
		number,
		onApply,
		onClose
	}: { page: PcPage; number: number; onApply: (q: Quad) => void; onClose: () => void } = $props();

	const NAMES = ['Top-left', 'Top-right', 'Bottom-right', 'Bottom-left'] as const;
	const ZOOM = 3;
	// Matches the .loupe size in CSS (smaller on narrow screens).
	let loupeSize = $state(132);

	let dialog: HTMLDialogElement | undefined = $state();
	let frame: HTMLDivElement | undefined = $state();
	let shownW = $state(0);
	// The editor works on a copy taken when it opens; Cancel leaves the page untouched.
	let corners = $state<Quad>(
		untrack(() => structuredClone($state.snapshot(page.corners) ?? fullQuad(1, 1)))
	);
	let active = $state(0);
	let dragging = $state(false);

	const W = $derived(page.photoW ?? 1);
	const H = $derived(page.photoH ?? 1);
	const valid = $derived(isConvex(corners));
	const loupeAt = $derived(corners[active]!);

	onMount(() => {
		loupeSize = matchMedia('(max-width: 560px)').matches ? 88 : 132;
		dialog?.showModal();
		frame?.querySelector<HTMLButtonElement>('.handle')?.focus();
	});

	function toPhoto(e: PointerEvent): { x: number; y: number } {
		const r = frame!.getBoundingClientRect();
		return {
			x: Math.min(W, Math.max(0, ((e.clientX - r.left) / r.width) * W)),
			y: Math.min(H, Math.max(0, ((e.clientY - r.top) / r.height) * H))
		};
	}

	function down(i: number, e: PointerEvent) {
		active = i;
		dragging = true;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		e.preventDefault();
	}

	function move(i: number, e: PointerEvent) {
		if (!dragging || active !== i) return;
		corners[i] = toPhoto(e);
	}

	function key(i: number, e: KeyboardEvent) {
		const step = ((e.shiftKey ? 10 : 1) * W) / Math.max(1, shownW);
		const d = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[
			e.key
		];
		if (!d) return;
		e.preventDefault();
		const c = corners[i]!;
		corners[i] = {
			x: Math.min(W, Math.max(0, c.x + d[0]! * step)),
			y: Math.min(H, Math.max(0, c.y + d[1]! * step))
		};
	}

	const pct = (v: number, of: number) => `${(v / of) * 100}%`;
</script>

<dialog
	bind:this={dialog}
	class="editor"
	aria-labelledby="editor-title"
	onclose={onClose}
	data-testid="corner-editor"
>
	<header>
		<p class="label">Page {String(number).padStart(2, '0')}</p>
		<h2 id="editor-title">Adjust the corners</h2>
		<p class="muted small" id="editor-help">
			Drag each corner onto the page's corner, or select it and use the arrow keys (Shift moves
			faster).
		</p>
	</header>

	<div class="stage">
		<div class="frame" bind:this={frame} bind:clientWidth={shownW}>
			{#if page.previewUrl}
				<img src={page.previewUrl} alt="Photo of page {number}" draggable="false" />
			{/if}
			<svg viewBox="0 0 {W} {H}" preserveAspectRatio="none" aria-hidden="true">
				<polygon
					points={corners.map((c) => `${c.x},${c.y}`).join(' ')}
					class:bad={!valid}
					vector-effect="non-scaling-stroke"
				/>
			</svg>
			{#each corners as c, i (i)}
				<button
					type="button"
					class="handle"
					class:active={active === i}
					style="left: {pct(c.x, W)}; top: {pct(c.y, H)}"
					aria-label="{NAMES[i]} corner"
					aria-describedby="editor-help"
					data-testid="corner-{i}"
					data-x={Math.round(c.x)}
					data-y={Math.round(c.y)}
					onfocus={() => (active = i)}
					onpointerdown={(e) => down(i, e)}
					onpointermove={(e) => move(i, e)}
					onpointerup={() => (dragging = false)}
					onpointercancel={() => (dragging = false)}
					onkeydown={(e) => key(i, e)}
				></button>
			{/each}
			{#if page.previewUrl && shownW}
				<div
					class="loupe"
					class:right={loupeAt.x < W / 2}
					aria-hidden="true"
					style="background-image: url({page.previewUrl}); background-size: {shownW *
						ZOOM}px auto; background-position: {loupeSize / 2 -
						(loupeAt.x / W) * shownW * ZOOM}px {loupeSize / 2 -
						(loupeAt.y / H) * (shownW * (H / W)) * ZOOM}px"
				></div>
			{/if}
		</div>
	</div>

	{#if !valid}
		<p class="warn" role="alert">
			The corners cross. Move them so they go round the page in order.
		</p>
	{/if}

	<footer>
		<div class="left">
			{#if page.detected}
				<button
					class="btn"
					type="button"
					onclick={() => (corners = structuredClone($state.snapshot(page.detected!)))}
				>
					Reset to detected
				</button>
			{/if}
			<button class="btn" type="button" onclick={() => (corners = fullQuad(W, H))}>
				Whole photo
			</button>
		</div>
		<div class="right-buttons">
			<button class="btn" type="button" onclick={() => dialog?.close()}>Cancel</button>
			<button
				class="btn btn-primary"
				type="button"
				disabled={!valid}
				onclick={() => {
					onApply($state.snapshot(corners));
					dialog?.close();
				}}
			>
				Apply
			</button>
		</div>
	</footer>
</dialog>

<style>
	.editor {
		width: min(920px, 96vw);
		max-height: 96dvh;
		padding: 0;
		border: 1px solid var(--line-strong);
		background: var(--bg);
		color: var(--fg);
	}
	.editor::backdrop {
		background: rgb(0 0 0 / 0.7);
	}
	header {
		padding: 20px 24px 12px;
		display: grid;
		gap: 6px;
	}
	h2 {
		font-size: 22px;
	}
	.small {
		font-size: 14px;
	}
	.stage {
		padding: 12px 24px;
		display: flex;
		justify-content: center;
		background: var(--card);
		border-top: 1px solid var(--line);
		border-bottom: 1px solid var(--line);
	}
	.frame {
		position: relative;
		touch-action: none;
		user-select: none;
	}
	.frame img {
		display: block;
		max-width: 100%;
		max-height: 62dvh;
	}
	svg {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		pointer-events: none;
	}
	polygon {
		fill: color-mix(in srgb, var(--accent-fill) 7%, transparent);
		stroke: var(--accent-fill);
		stroke-width: 2;
	}
	polygon.bad {
		stroke: var(--danger);
	}
	.handle {
		position: absolute;
		width: 28px;
		height: 28px;
		margin: -14px 0 0 -14px;
		border: 2px solid var(--accent-fill);
		background: color-mix(in srgb, #000 35%, transparent);
		cursor: grab;
		touch-action: none;
	}
	.handle::after {
		content: '';
		position: absolute;
		left: 50%;
		top: 50%;
		width: 4px;
		height: 4px;
		margin: -2px 0 0 -2px;
		background: var(--accent-fill);
	}
	.handle.active {
		background: color-mix(in srgb, var(--accent-fill) 35%, transparent);
	}
	.handle:focus-visible {
		outline: 2px solid #fff;
		outline-offset: 2px;
	}
	.loupe {
		position: absolute;
		top: 8px;
		left: 8px;
		width: 132px;
		height: 132px;
		border: 1px solid var(--line-strong);
		background-color: #000;
		background-repeat: no-repeat;
		pointer-events: none;
	}
	.loupe.right {
		left: auto;
		right: 8px;
	}
	@media (max-width: 560px) {
		.loupe {
			width: 88px;
			height: 88px;
		}
		.stage {
			padding: 8px;
		}
	}
	.loupe::before,
	.loupe::after {
		content: '';
		position: absolute;
		background: var(--accent-fill);
	}
	.loupe::before {
		left: 50%;
		top: 20%;
		bottom: 20%;
		width: 1px;
	}
	.loupe::after {
		top: 50%;
		left: 20%;
		right: 20%;
		height: 1px;
	}
	.warn {
		padding: 10px 24px 0;
		color: var(--danger);
		font-size: 14px;
	}
	footer {
		display: flex;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 10px;
		padding: 16px 24px 20px;
	}
	.left,
	.right-buttons {
		display: flex;
		gap: 10px;
		flex-wrap: wrap;
	}
</style>
