<script lang="ts">
	import { onMount } from 'svelte';
	import { currentTheme, setTheme, type Theme } from '#lib/theme.js';

	let theme = $state<Theme>('dark');
	onMount(() => (theme = currentTheme()));

	function toggle() {
		theme = theme === 'dark' ? 'light' : 'dark';
		setTheme(theme);
	}
</script>

<button
	class="toggle"
	type="button"
	onclick={toggle}
	aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
	title={theme === 'dark' ? 'Light theme' : 'Dark theme'}
>
	<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
		<circle cx="8" cy="8" r="6.5" fill="none" stroke="currentColor" />
		<path d="M8 1.5a6.5 6.5 0 0 1 0 13z" fill="currentColor" />
	</svg>
</button>

<style>
	.toggle {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 36px;
		height: 36px;
		border: 1px solid var(--line);
		background: transparent;
		cursor: pointer;
	}
	.toggle:hover {
		border-color: var(--line-strong);
	}
</style>
