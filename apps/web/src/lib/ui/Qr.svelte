<script lang="ts">
	import { renderSVG } from 'uqr';

	let { text, label }: { text: string; label: string } = $props();

	// Always dark modules on white with a quiet zone, whatever the theme: phone cameras need it.
	const svg = $derived(
		renderSVG(text, { ecc: 'L', border: 2, whiteColor: '#ffffff', blackColor: '#0a0a0a' })
	);
</script>

<div class="qr" role="img" aria-label={label}>
	<!-- eslint-disable-next-line svelte/no-at-html-tags -- SVG generated locally by uqr from our own URL -->
	{@html svg}
	<span class="tick tl"></span><span class="tick tr"></span><span class="tick bl"></span><span
		class="tick br"
	></span>
</div>

<style>
	.qr {
		position: relative;
		background: #ffffff;
		padding: 6px;
		line-height: 0;
	}
	.qr :global(svg) {
		width: 100%;
		height: auto;
		display: block;
	}
	/* Corner ticks just outside the code, like a viewfinder. */
	.tick {
		position: absolute;
		width: 14px;
		height: 14px;
		border-color: var(--fg);
		border-style: solid;
		border-width: 0;
	}
	.tl {
		top: -8px;
		left: -8px;
		border-top-width: 1px;
		border-left-width: 1px;
	}
	.tr {
		top: -8px;
		right: -8px;
		border-top-width: 1px;
		border-right-width: 1px;
	}
	.bl {
		bottom: -8px;
		left: -8px;
		border-bottom-width: 1px;
		border-left-width: 1px;
	}
	.br {
		bottom: -8px;
		right: -8px;
		border-bottom-width: 1px;
		border-right-width: 1px;
	}
</style>
