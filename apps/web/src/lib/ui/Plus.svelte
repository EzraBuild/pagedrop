<script lang="ts">
	/** Small crosshair where hairlines meet. Purely decorative. */
	let { pos }: { pos: 'tl' | 'tr' | 'bl' | 'br' } = $props();
</script>

<svg class="plus {pos}" width="13" height="13" viewBox="0 0 13 13" aria-hidden="true">
	<path d="M6.5 0v13M0 6.5h13" stroke="currentColor" />
</svg>

<style>
	.plus {
		position: absolute;
		color: var(--subtle);
		z-index: 1;
	}
	.tl {
		top: -7px;
		left: -7px;
	}
	.tr {
		top: -7px;
		right: -7px;
	}
	.bl {
		bottom: -7px;
		left: -7px;
	}
	.br {
		bottom: -7px;
		right: -7px;
	}
</style>
