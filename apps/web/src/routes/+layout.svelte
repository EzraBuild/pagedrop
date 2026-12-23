<script lang="ts">
	import '../app.css';
	import { onMount } from 'svelte';
	import favicon from '#lib/assets/favicon.svg';
	import type { LayoutProps } from './$types';

	let { children }: LayoutProps = $props();

	// On the first visit the page loads before the service worker runs. Tell it
	// what was loaded (scripts, fonts, the scan worker) so all of it works offline.
	onMount(() => {
		if (!('serviceWorker' in navigator)) return;
		void navigator.serviceWorker.ready.then((reg) => {
			const paths = performance
				.getEntriesByType('resource')
				.map((e) => new URL(e.name))
				.filter((u) => u.origin === location.origin)
				.map((u) => u.pathname);
			reg.active?.postMessage({ t: 'loaded', paths });
		});
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{@render children()}
