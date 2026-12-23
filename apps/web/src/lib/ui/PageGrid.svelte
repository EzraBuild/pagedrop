<script lang="ts">
	import { CHECK_BELOW, type PcPage } from '#lib/pc/pages.svelte.js';
	import Icon from './Icon.svelte';

	let {
		pages,
		canRetake,
		onAdjust,
		onRetry,
		onMove,
		onRotate,
		onRetake,
		onDelete
	}: {
		pages: PcPage[];
		/** The phone is connected, so it can be asked to retake a page. */
		canRetake: boolean;
		onAdjust: (id: string) => void;
		onRetry: (id: string) => void;
		/** Move a page to a new position (0-based). */
		onMove: (id: string, to: number) => void;
		onRotate: (id: string) => void;
		onRetake: (id: string) => void;
		onDelete: (id: string) => void;
	} = $props();

	let dragId = $state<string | null>(null);
	let overIndex = $state<number | null>(null);

	const pct = (p: PcPage) => (p.size ? Math.min(100, Math.round((p.received / p.size) * 100)) : 0);
	const unsure = (p: PcPage) => p.state === 'done' && (!p.found || p.score < CHECK_BELOW);

	function drop(i: number) {
		if (dragId) onMove(dragId, i);
		dragId = null;
		overIndex = null;
	}
</script>

<ol class="grid" aria-label="Pages" data-testid="pc-pages">
	{#each pages as p, i (p.id)}
		<li
			class="card"
			class:dragging={dragId === p.id}
			class:drop-target={overIndex === i && dragId !== null && dragId !== p.id}
			data-testid="pc-page"
			data-id={p.id}
			data-received={p.full ? 'true' : 'false'}
			data-processed={p.state === 'done' ? 'true' : 'false'}
			data-process-ms={p.processMs === null ? undefined : Math.round(p.processMs)}
			draggable={p.state === 'done'}
			ondragstart={(e) => {
				dragId = p.id;
				e.dataTransfer?.setData('text/plain', p.id);
				if (e.dataTransfer) e.dataTransfer.effectAllowed = 'move';
			}}
			ondragover={(e) => {
				if (!dragId) return;
				e.preventDefault();
				overIndex = i;
			}}
			ondrop={(e) => {
				e.preventDefault();
				drop(i);
			}}
			ondragend={() => {
				dragId = null;
				overIndex = null;
			}}
		>
			<div class="thumb">
				{#if p.thumbUrl}
					<img src={p.thumbUrl} alt="Page {i + 1}" draggable="false" />
				{:else if p.previewUrl}
					<img src={p.previewUrl} alt="Page {i + 1} (photo)" class="raw" draggable="false" />
				{:else}
					<span class="receiving mono">Receiving…</span>
				{/if}
			</div>
			<div class="meta">
				<span class="mono n">{String(i + 1).padStart(2, '0')}</span>
				{#if p.retakeAsked}
					<span class="mono warn">Retake asked</span>
				{:else if !p.full}
					<span class="mono muted">Full photo {pct(p)}%</span>
				{:else if p.state === 'waiting' || p.state === 'working'}
					<span class="mono muted">Straightening…</span>
				{:else if p.state === 'failed'}
					<span class="mono bad">Failed</span>
				{:else if unsure(p)}
					<span class="mono warn">Check corners</span>
				{:else}
					<span class="mono ready">Ready</span>
				{/if}
			</div>
			{#if p.full && (p.state === 'done' || p.state === 'failed')}
				{#if p.state === 'failed'}
					<div class="failed">
						<button class="link" type="button" onclick={() => onRetry(p.id)} title={p.error ?? ''}>
							Try again
						</button>
					</div>
				{/if}
				<div class="actions">
					<button
						type="button"
						class="icon"
						disabled={i === 0}
						onclick={() => onMove(p.id, i - 1)}
						aria-label="Move page {i + 1} earlier"
						title="Move earlier"
					>
						<Icon name="left" />
					</button>
					<button
						type="button"
						class="icon"
						disabled={i === pages.length - 1}
						onclick={() => onMove(p.id, i + 1)}
						aria-label="Move page {i + 1} later"
						title="Move later"
					>
						<Icon name="right" />
					</button>
					<button
						type="button"
						class="icon"
						onclick={() => onRotate(p.id)}
						aria-label="Rotate page {i + 1}"
						title="Rotate"
					>
						<Icon name="rotate" />
					</button>
					{#if p.photoW}
						<button
							type="button"
							class="icon"
							onclick={() => onAdjust(p.id)}
							aria-label="Adjust corners of page {i + 1}"
							title="Adjust corners"
						>
							<Icon name="corners" />
						</button>
					{/if}
					<button
						type="button"
						class="icon"
						disabled={!canRetake || p.retakeAsked}
						onclick={() => onRetake(p.id)}
						aria-label="Retake page {i + 1} with the phone"
						title={canRetake ? 'Ask the phone to retake' : 'Connect the phone to retake'}
					>
						<Icon name="retake" />
					</button>
					<button
						type="button"
						class="icon danger"
						onclick={() => onDelete(p.id)}
						aria-label="Delete page {i + 1}"
						title="Delete"
					>
						<Icon name="delete" />
					</button>
				</div>
			{/if}
			{#if !p.full}
				<div
					class="bar"
					role="progressbar"
					aria-label="Receiving page {i + 1}"
					aria-valuenow={pct(p)}
					aria-valuemin="0"
					aria-valuemax="100"
				>
					<span style="width: {pct(p)}%"></span>
				</div>
			{/if}
		</li>
	{/each}
</ol>

<style>
	.grid {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(168px, 1fr));
		gap: 16px;
		align-items: start;
	}
	.card {
		position: relative;
		border: 1px solid var(--line);
		background: var(--card);
	}
	.card[draggable='true'] {
		cursor: grab;
	}
	.card.dragging {
		opacity: 0.4;
	}
	.card.drop-target {
		outline: 2px solid var(--accent-fill);
		outline-offset: 2px;
	}
	/* Same box for every page; tall receipts and landscape pages sit inside it whole. */
	.thumb {
		display: flex;
		align-items: center;
		justify-content: center;
		height: 210px;
		padding: 10px;
		background: var(--bg);
	}
	.thumb img {
		max-width: 100%;
		max-height: 100%;
		display: block;
		background: #fff;
		box-shadow: 0 0 0 1px var(--line);
	}
	.thumb img.raw {
		opacity: 0.55;
		background: transparent;
	}
	.receiving {
		font-size: 12px;
		color: var(--subtle);
	}
	.meta {
		display: flex;
		justify-content: space-between;
		padding: 8px 10px;
		border-top: 1px solid var(--line);
		font-size: 12px;
	}
	.n {
		color: var(--subtle);
	}
	.ready {
		color: var(--accent);
	}
	.warn {
		color: #a35f00;
	}
	:global([data-theme='dark']) .warn {
		color: #f5a524;
	}
	.bad {
		color: var(--danger);
	}
	.failed {
		padding: 0 10px 6px;
	}
	.actions {
		display: flex;
		border-top: 1px solid var(--line);
	}
	.icon {
		flex: 1;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		height: 34px;
		border: 0;
		border-right: 1px solid var(--line);
		background: transparent;
		color: var(--muted);
		cursor: pointer;
	}
	.icon:last-child {
		border-right: 0;
	}
	.icon:hover:not(:disabled) {
		color: var(--fg);
		background: var(--bg);
	}
	.icon.danger:hover:not(:disabled) {
		color: var(--danger);
	}
	.icon:disabled {
		opacity: 0.35;
		cursor: not-allowed;
	}
	.icon:focus-visible {
		outline-offset: -2px;
	}
	.link {
		border: 0;
		padding: 0;
		background: none;
		font-size: 12px;
		color: var(--muted);
		text-decoration: underline;
		text-underline-offset: 3px;
		cursor: pointer;
	}
	.link:hover {
		color: var(--fg);
	}
	.bar {
		position: absolute;
		left: 0;
		right: 0;
		bottom: 0;
		height: 2px;
		background: var(--line);
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--accent-fill);
		transition: width 0.15s linear;
	}
</style>
