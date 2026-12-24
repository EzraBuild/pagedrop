<script lang="ts">
	/**
	 * The landing hero's stage: a page made of pixel cells travels from phone to
	 * PC in five steps, with a card underneath that types what is happening.
	 * Each step on the timeline is a button. Reduced motion shows finished
	 * steps without movement; the animation stops when off screen or hidden.
	 */
	import { onMount } from 'svelte';
	import { debugOn } from '#lib/debug.js';
	import Plus from '#lib/ui/Plus.svelte';
	import { type Palette, type Pointer, Painter, readPalette } from './draw.js';
	import {
		H,
		LOOP,
		MONITOR_SIDE,
		STEPS,
		W,
		captionAt,
		stepAt,
		stepDone,
		stepProgress,
		uprightRect
	} from './scene.js';

	let root: HTMLDivElement;
	let box: HTMLDivElement;
	let canvas: HTMLCanvasElement;

	let now = $state(0);
	let playing = $state(true);
	let onScreen = $state(true);
	let pageHidden = $state(false);
	const cap = $derived(captionAt(now));
	const step = $derived(stepAt(now));
	const progress = $derived(stepProgress(now));

	let painter: Painter | null = null;
	let pal: Palette | null = null;
	const pointer: Pointer = { x: 0, y: 0, k: 0 };
	let pointerIn = false;
	let raf = 0;
	let last = 0;

	// Where the HTML labels sit, in the drawing's own units.
	const pct = (x: number, y: number) => `left: ${(x / W) * 100}%; top: ${(y / H) * 100}%`;
	const page = uprightRect(MONITOR_SIDE);
	const a4At = pct(page.x + page.w + 8, page.y - 2);
	const linkAt = pct(130, 58);

	function paint() {
		if (painter && pal) painter.draw(now, pal, pointer.k > 0.001 ? pointer : null);
	}

	function tick(ts: number) {
		const dt = last ? Math.min((ts - last) / 1000, 0.05) : 0;
		last = ts;
		now = (now + dt) % LOOP;
		pointer.k += ((pointerIn ? 1 : 0) - pointer.k) * Math.min(1, dt * 8);
		paint();
		raf = requestAnimationFrame(tick);
	}

	// Run the clock only while playing, on screen and in a visible tab.
	$effect(() => {
		if (!(playing && onScreen && !pageHidden)) return;
		last = 0;
		raf = requestAnimationFrame(tick);
		return () => cancelAnimationFrame(raf);
	});

	/** Playing: start the step. Paused: show it finished. */
	function jump(i: number) {
		now = playing ? STEPS[i]!.start : stepDone(i);
		paint();
	}

	function move(e: PointerEvent) {
		if (e.pointerType !== 'mouse') return;
		const r = box.getBoundingClientRect();
		pointer.x = ((e.clientX - r.left) / r.width) * W;
		pointer.y = ((e.clientY - r.top) / r.height) * H;
		pointerIn = true;
	}

	onMount(() => {
		try {
			painter = new Painter(canvas);
		} catch {
			// No canvas: the card and the timeline still tell the story.
			return;
		}
		pal = readPalette(root);
		const motion = matchMedia('(prefers-reduced-motion: reduce)');
		if (motion.matches) {
			playing = false;
			now = stepDone(STEPS.length - 1);
		}
		const onMotion = () => {
			if (!motion.matches) return;
			playing = false;
			now = stepDone(stepAt(now));
			paint();
		};
		motion.addEventListener('change', onMotion);
		if (debugOn()) {
			// Test hook: pause and draw any moment of the loop.
			(window as Window & { pagedropStage?: { seek(t: number): void } }).pagedropStage = {
				seek(t) {
					playing = false;
					now = t;
					pal = readPalette(root);
					paint();
				}
			};
		}

		const fit = () => {
			painter?.resize(box.clientWidth, devicePixelRatio);
			paint();
		};
		fit();
		const resize = new ResizeObserver(fit);
		resize.observe(box);
		// One callback can carry several entries (WebKit sends "not yet" and
		// "visible" together on load): the last one is the current state.
		const seen = new IntersectionObserver((entries) => {
			onScreen = entries.at(-1)?.isIntersecting ?? true;
		});
		seen.observe(box);
		const onVisibility = () => (pageHidden = document.hidden);
		document.addEventListener('visibilitychange', onVisibility);
		const theme = new MutationObserver(() => {
			pal = readPalette(root);
			paint();
		});
		theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

		return () => {
			motion.removeEventListener('change', onMotion);
			resize.disconnect();
			seen.disconnect();
			theme.disconnect();
			document.removeEventListener('visibilitychange', onVisibility);
		};
	});
</script>

<div
	class="stage"
	bind:this={root}
	data-testid="hero-stage"
	data-step={step}
	data-playing={playing}
	data-running={playing && onScreen && !pageHidden}
>
	<p class="visually-hidden">
		An animation of how Pagedrop works: your phone pairs with your computer by scanning a code,
		finds the page in its photo, and sends it straight to the computer, where it is straightened,
		cleaned and made searchable.
	</p>
	<div class="rig">
		<span class="hl top" aria-hidden="true"></span>
		<span class="hl bottom" aria-hidden="true"></span>
		<span class="vl left" aria-hidden="true"></span>
		<span class="vl right" aria-hidden="true"></span>
		<Plus pos="tl" /><Plus pos="tr" /><Plus pos="bl" /><Plus pos="br" />

		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="canvas-box"
			bind:this={box}
			onpointermove={move}
			onpointerleave={() => (pointerIn = false)}
		>
			<canvas bind:this={canvas} aria-hidden="true" data-testid="stage-canvas"></canvas>
			<span class="tag-link mono" style={linkAt} style:opacity={cap.link} aria-hidden="true">
				Direct · encrypted
			</span>
			<span class="tag-a4 mono" style={a4At} style:opacity={cap.a4} aria-hidden="true">A4</span>
		</div>

		<div class="card mono" aria-hidden="true" data-testid="stage-card">
			<span class="prompt">›</span>
			<span class="cmd">
				{cap.text.slice(0, cap.shown)}{#if cap.caret}<span class="caret"></span>{/if}
			</span>
			<span class="status" class:done={cap.status === 'done'}>
				{#if cap.status === 'busy'}
					<span class="spin"></span>
				{:else if cap.status === 'done'}
					<svg width="12" height="12" viewBox="0 0 12 12">
						<path d="M2 6.5 4.8 9 10 3" fill="none" stroke="currentColor" stroke-width="1.4" />
					</svg>
				{/if}
				{cap.statusText}
			</span>
		</div>

		<div class="note-slot" aria-hidden="true">
			<span class="drop-line" style:opacity={cap.noteA}></span>
			<span class="pill note" style:opacity={cap.noteA}>
				{#if cap.ready}<span class="dot live"></span><span class="ready">Ready</span>{/if}
				{cap.note}
			</span>
		</div>

		<button
			class="toggle mono"
			type="button"
			onclick={() => (playing = !playing)}
			aria-label={playing ? 'Pause animation' : 'Play animation'}
			data-testid="stage-toggle"
		>
			<svg width="10" height="10" viewBox="0 0 10 10" aria-hidden="true">
				{#if playing}
					<path d="M2.5 1.5v7M7.5 1.5v7" stroke="currentColor" stroke-width="1.6" />
				{:else}
					<path d="M2.5 1.2v7.6L8.8 5z" fill="currentColor" />
				{/if}
			</svg>
			<span>{playing ? 'Pause' : 'Play'}</span>
		</button>
	</div>

	<div class="timeline" role="group" aria-label="Steps of the animation">
		{#each STEPS as s, i (s.label)}
			<button
				class="step mono"
				class:on={i === step}
				class:past={i < step}
				type="button"
				aria-current={i === step ? 'step' : undefined}
				onclick={() => jump(i)}
				data-testid="stage-step"
			>
				<span class="track" aria-hidden="true">
					<span class="fill" style:transform="scaleX({i < step ? 1 : i === step ? progress : 0})"
					></span>
				</span>
				<span class="name"><span class="num">0{i + 1}</span> {s.label}</span>
			</button>
		{/each}
	</div>
</div>

<style>
	.stage {
		/* The soft light behind the props, on the dark theme only. */
		--stage-glow: 0.06;
		position: relative;
		display: flex;
		flex-direction: column;
		justify-content: center;
		padding: 40px 40px 8px;
		overflow: hidden;
	}
	:global([data-theme='light']) .stage {
		--stage-glow: 0;
	}
	.rig {
		position: relative;
	}
	.hl,
	.vl {
		position: absolute;
		background: var(--line);
		pointer-events: none;
	}
	/* The lines run on to the edges of the column; the column clips them. */
	.hl {
		left: -1000px;
		right: -1000px;
		height: 1px;
	}
	.hl.top {
		top: 0;
		overflow: hidden;
	}
	/* A soft light that runs along the top line now and then. */
	.hl.top::after {
		content: '';
		position: absolute;
		top: 0;
		left: 0;
		width: 160px;
		height: 1px;
		background: linear-gradient(90deg, transparent, var(--fg), transparent);
		opacity: 0.5;
		animation: sweep 7s ease-in-out infinite;
	}
	@keyframes sweep {
		0% {
			transform: translateX(800px);
		}
		60%,
		100% {
			transform: translateX(1900px);
		}
	}
	.hl.bottom {
		bottom: 0;
	}
	.vl {
		top: -1000px;
		bottom: -1000px;
		width: 1px;
	}
	.vl.left {
		left: 0;
	}
	.vl.right {
		right: 0;
	}

	.canvas-box {
		position: relative;
		aspect-ratio: 560 / 370;
	}
	canvas {
		display: block;
		width: 100%;
		height: 100%;
	}
	.tag-link,
	.tag-a4 {
		position: absolute;
		font-size: 10px;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		white-space: nowrap;
		pointer-events: none;
	}
	.tag-link {
		transform: translate(-50%, -50%);
		padding: 3px 8px;
		border: 1px solid var(--line-strong);
		background: var(--bg);
		color: var(--muted);
	}
	.tag-a4 {
		color: var(--accent);
	}

	.card {
		display: flex;
		align-items: center;
		gap: 10px;
		width: 78.6%;
		margin: 0 auto;
		padding: 0 14px;
		height: 42px;
		border: 1px solid var(--line-strong);
		background: var(--card);
		font-size: 12px;
		white-space: nowrap;
	}
	.prompt {
		color: var(--subtle);
	}
	.cmd {
		flex: 1;
		min-width: 0;
		overflow: hidden;
		color: var(--fg);
	}
	.caret {
		display: inline-block;
		width: 7px;
		height: 13px;
		margin-left: 1px;
		vertical-align: -2px;
		background: var(--fg);
		animation: blink 1s steps(1) infinite;
	}
	@keyframes blink {
		50% {
			opacity: 0;
		}
	}
	.status {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		font-size: 10px;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		color: var(--subtle);
	}
	.status.done {
		color: var(--fg);
	}
	.status.done svg {
		color: var(--accent);
	}
	.spin {
		width: 11px;
		height: 11px;
		border: 1px solid var(--line-strong);
		border-top-color: var(--fg);
		border-radius: 50%;
		animation: spin 0.8s linear infinite;
	}
	@keyframes spin {
		to {
			transform: rotate(360deg);
		}
	}

	.note-slot {
		display: flex;
		flex-direction: column;
		align-items: center;
		height: 52px;
	}
	.drop-line {
		width: 0;
		height: 14px;
		border-left: 1px dashed var(--line-strong);
	}
	.note {
		background: var(--bg);
		font-size: 11px;
		white-space: nowrap;
	}
	.ready {
		color: var(--fg);
		text-transform: uppercase;
		letter-spacing: 0.1em;
		font-size: 10px;
	}

	.toggle {
		position: absolute;
		top: 10px;
		right: 10px;
		display: inline-flex;
		align-items: center;
		gap: 6px;
		height: 26px;
		padding: 0 9px;
		border: 1px solid var(--line);
		background: var(--bg);
		color: var(--muted);
		font-size: 10px;
		letter-spacing: 0.1em;
		text-transform: uppercase;
		cursor: pointer;
		z-index: 2;
	}
	.toggle:hover {
		color: var(--fg);
		border-color: var(--line-strong);
	}

	.timeline {
		display: grid;
		grid-template-columns: repeat(5, minmax(0, 1fr));
		margin-top: -1px;
	}
	.step {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		height: 46px;
		padding: 0;
		border: 0;
		background: none;
		color: var(--subtle);
		font-size: 11px;
		letter-spacing: 0.06em;
		text-transform: uppercase;
		white-space: nowrap;
		cursor: pointer;
	}
	.step:hover,
	.step.past {
		color: var(--muted);
	}
	.step.on {
		color: var(--fg);
	}
	.name {
		display: inline-flex;
		gap: 7px;
	}
	.num {
		opacity: 0.7;
	}
	.track {
		position: absolute;
		top: 0;
		left: 0;
		right: 0;
		height: 1px;
	}
	/* A tick where each step starts, crossing the line like a ruler mark. */
	.track::before {
		content: '';
		position: absolute;
		left: 0;
		top: -3px;
		width: 1px;
		height: 7px;
		background: var(--line-strong);
	}
	.step:first-child .track::before {
		display: none;
	}
	.fill {
		position: absolute;
		inset: 0;
		background: var(--line-strong);
		transform-origin: left;
	}
	.step.on .fill {
		background: var(--fg);
	}

	/* Narrower stages: tighter labels, so "04 Straighten" keeps some room. */
	@media (max-width: 1180px) {
		.stage {
			padding-inline: 32px;
		}
		.step {
			font-size: 10.5px;
			letter-spacing: 0.02em;
		}
		.name {
			gap: 5px;
		}
	}
	@media (max-width: 640px) {
		.stage {
			padding: 24px 16px 4px;
		}
		.card {
			width: 92%;
			font-size: 11px;
			padding: 0 10px;
			height: 38px;
		}
		.note {
			font-size: 10px;
		}
		.tag-link {
			font-size: 9px;
			letter-spacing: 0.04em;
			padding: 2px 6px;
		}
		.toggle {
			top: 6px;
			right: 6px;
		}
	}
	@media (max-width: 480px) {
		.stage {
			padding-inline: 12px;
		}
		.num {
			display: none;
		}
		.step {
			font-size: 10px;
			letter-spacing: 0;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.hl.top::after,
		.caret,
		.spin {
			animation: none;
		}
	}
</style>
