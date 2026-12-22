<script lang="ts">
	import { resolve } from '$app/paths';
</script>

<a class="mark" href={resolve('/')} aria-label="Pagedrop home">
	<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
		<rect x="3.5" y="0.5" width="11" height="14" fill="none" stroke="currentColor" />
		<rect x="3" y="11" width="12" height="7" fill="var(--accent-fill)" />
		<path d="M6.5 4.5h5M6.5 7h5" stroke="currentColor" />
	</svg>
	<span>pagedrop</span>
</a>

<style>
	.mark {
		display: inline-flex;
		align-items: center;
		gap: 10px;
		font-weight: 500;
		letter-spacing: -0.02em;
		text-decoration: none;
	}
</style>
