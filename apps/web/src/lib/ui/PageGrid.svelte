<script lang="ts">
	import { CHECK_BELOW, type PcPage } from '#lib/pc/pages.svelte.js';

	let {
		pages,
		onAdjust,
		onRetry
	}: {
		pages: PcPage[];
		onAdjust: (id: string) => void;
		onRetry: (id: string) => void;
	} = $props();

	const pct = (p: PcPage) => (p.size ? Math.min(100, Math.round((p.received / p.size) * 100)) : 0);
	const unsure = (p: PcPage) => p.state === 'done' && (!p.found || p.score < CHECK_BELOW);
</script>

<ol class="grid" aria-label="Pages" data-testid="pc-pages">
	{#each pages as p, i (p.id)}
		<li
			class="card"
			data-testid="pc-page"
			data-received={p.full ? 'true' : 'false'}
			data-processed={p.state === 'done' ? 'true' : 'false'}
			data-process-ms={p.processMs === null ? undefined : Math.round(p.processMs)}
		>
			<div class="thumb">
				{#if p.thumbUrl}
					<img src={p.thumbUrl} alt="Page {i + 1}" />
				{:else if p.previewUrl}
					<img src={p.previewUrl} alt="Page {i + 1} (photo)" class="raw" />
				{:else}
					<span class="receiving mono">Receiving…</span>
				{/if}
			</div>
			<div class="meta">
				<span class="mono n">{String(i + 1).padStart(2, '0')}</span>
				{#if !p.full}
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
				<div class="actions">
					{#if p.state === 'failed'}
						<button class="link" type="button" onclick={() => onRetry(p.id)} title={p.error ?? ''}>
							Try again
						</button>
					{/if}
					{#if p.photoW}
						<button
							class="link"
							type="button"
							onclick={() => onAdjust(p.id)}
							aria-label="Adjust corners of page {i + 1}"
						>
							Adjust corners
						</button>
					{/if}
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
		grid-template-columns: repeat(auto-fill, minmax(150px, 1fr));
		gap: 16px;
		align-items: start;
	}
	.card {
		position: relative;
		border: 1px solid var(--line);
		background: var(--card);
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
		color: #c27a00;
	}
	:global([data-theme='dark']) .warn {
		color: #f5a524;
	}
	.bad {
		color: var(--danger);
	}
	.actions {
		display: flex;
		gap: 12px;
		padding: 0 10px 8px;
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
