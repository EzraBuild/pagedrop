<script lang="ts">
	import type { Snippet } from 'svelte';

	let { children }: { children: Snippet } = $props();
</script>

<svelte:head>
	<meta name="robots" content="noindex" />
</svelte:head>

<div class="lab">
	{@render children()}
</div>

<style>
	.lab {
		min-height: 100dvh;
		padding: 24px;
		background: #050505;
		color: #f5f5f5;
		font:
			14px/1.5 system-ui,
			sans-serif;
	}
	.lab :global(h1) {
		font-size: 18px;
		margin: 0 0 12px;
	}
	.lab :global(table) {
		border-collapse: collapse;
		margin-top: 12px;
		font-variant-numeric: tabular-nums;
	}
	.lab :global(td),
	.lab :global(th) {
		border: 1px solid #2a2a2a;
		padding: 4px 8px;
		text-align: left;
	}
	.lab :global(.mono) {
		font-family: ui-monospace, monospace;
		font-size: 12px;
		word-break: break-all;
	}
	.lab :global(.err) {
		color: #ff8a80;
	}
</style>
