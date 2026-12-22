<script lang="ts">
	import type { PcPage } from '#lib/pc/pages.svelte.js';

	let { pages }: { pages: PcPage[] } = $props();

	const pct = (p: PcPage) => (p.size ? Math.min(100, Math.round((p.received / p.size) * 100)) : 0);
</script>

<ol class="grid" aria-label="Pages" data-testid="pc-pages">
	{#each pages as p, i (p.id)}
		<li class="card" data-testid="pc-page" data-ready={p.full ? 'true' : 'false'}>
			<div class="thumb" style="aspect-ratio: {p.width} / {p.height}">
				{#if p.previewUrl}
					<img src={p.previewUrl} alt="Page {i + 1}" />
				{:else}
					<span class="receiving mono">Receiving…</span>
				{/if}
			</div>
			<div class="meta">
				<span class="mono n">{String(i + 1).padStart(2, '0')}</span>
				{#if p.full}
					<span class="mono ready">Ready</span>
				{:else}
					<span class="mono muted">Full photo {pct(p)}%</span>
				{/if}
			</div>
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
	.thumb {
		display: flex;
		align-items: center;
		justify-content: center;
		max-height: 260px;
		overflow: hidden;
		background: var(--bg);
	}
	.thumb img {
		width: 100%;
		height: 100%;
		object-fit: contain;
		display: block;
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
