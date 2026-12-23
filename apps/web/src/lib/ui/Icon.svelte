<script lang="ts">
	/** Small line icons for page actions. Decorative: the button carries the label. */
	export type IconName = 'left' | 'right' | 'rotate' | 'retake' | 'corners' | 'delete';
	let { name }: { name: IconName } = $props();
</script>

<svg
	width="16"
	height="16"
	viewBox="0 0 16 16"
	aria-hidden="true"
	fill="none"
	stroke="currentColor"
>
	{#if name === 'left'}
		<path d="M10 3.5 5.5 8l4.5 4.5" />
	{:else if name === 'right'}
		<path d="M6 3.5 10.5 8 6 12.5" />
	{:else if name === 'rotate'}
		<path d="M12.5 8a4.5 4.5 0 1 1-1.3-3.2" />
		<path d="M11.5 1.8v3.4H8.1" />
	{:else if name === 'retake'}
		<rect x="1.5" y="4.5" width="13" height="9" />
		<circle cx="8" cy="9" r="2.5" />
		<path d="M5.5 4.5 6.5 2.5h3l1 2" />
	{:else if name === 'corners'}
		<path d="M2 5.5V2h3.5M10.5 2H14v3.5M14 10.5V14h-3.5M5.5 14H2v-3.5" />
	{:else if name === 'delete'}
		<path d="M2.5 4.5h11M6 4.5V2.5h4v2M4 4.5l.8 9h6.4l.8-9" />
	{/if}
</svg>
