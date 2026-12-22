<script lang="ts">
	import { onMount } from 'svelte';
	import { PUBLIC_SIGNAL_URL } from '$app/env/public';
	import { GuestSession, isValidSecret, type GuestState } from '@pagedrop/pairing';
	import Mark from '#lib/ui/Mark.svelte';
	import { deviceIdFor, deviceLabel } from '#lib/device.js';
	import { missingFeatures } from '#lib/support.js';

	type View = GuestState | { s: 'invalid' } | { s: 'unsupported'; missing: string[] };

	const SECRET_KEY = 'pagedrop:secret';
	let view = $state<View>({ s: 'connecting' });
	let session: GuestSession | null = null;

	/**
	 * The secret arrives in the URL fragment. Keep it in this tab's storage and
	 * take it out of the address bar, so it doesn't linger in history or get
	 * shared by accident, while a reload still reconnects.
	 */
	function takeSecret(): string | null {
		const fromHash = location.hash.slice(1);
		if (isValidSecret(fromHash)) {
			try {
				sessionStorage.setItem(SECRET_KEY, fromHash);
			} catch {
				// Storage blocked: the fragment stays so a reload still works.
				return fromHash;
			}
			history.replaceState(null, '', location.pathname);
			return fromHash;
		}
		try {
			const stored = sessionStorage.getItem(SECRET_KEY);
			return stored && isValidSecret(stored) ? stored : null;
		} catch {
			return null;
		}
	}

	onMount(() => {
		const missing = missingFeatures().filter((m) => m !== 'IndexedDB');
		if (missing.length) {
			view = { s: 'unsupported', missing };
			return;
		}
		const secret = takeSecret();
		if (!secret) {
			view = { s: 'invalid' };
			return;
		}
		session = new GuestSession({
			signalUrl: PUBLIC_SIGNAL_URL,
			secret,
			phone: { device: deviceIdFor(secret), label: deviceLabel() }
		});
		session.on('state', (s) => (view = s));
		void session.start();
		return () => session?.close();
	});

	const copy = $derived.by((): { dot: string; title: string; body?: string } => {
		switch (view.s) {
			case 'connecting':
				return { dot: 'warn', title: 'Connecting to your PC…' };
			case 'pc-missing':
				return {
					dot: 'bad',
					title: "Can't find your PC.",
					body: 'Check the Pagedrop tab is still open on your computer. If it shows a new code, scan that one.'
				};
			case 'pairing':
				return { dot: 'warn', title: 'Linking with your PC…' };
			case 'connected':
				return {
					dot: 'live',
					title: 'Connected to your PC.',
					body: 'Keep this page open. Your photos go straight to the PC, encrypted, and nowhere else.'
				};
			case 'reconnecting':
				return { dot: 'warn', title: 'Reconnecting…', body: 'Your pages are safe on this phone.' };
			case 'direct-failed':
				return {
					dot: 'bad',
					title: "Can't reach your PC directly.",
					body: 'This happens on mobile data and some guest or office Wi-Fi. Join the same Wi-Fi as your PC, then try again.'
				};
			case 'refused':
				return {
					dot: 'bad',
					title: 'This code belongs to another phone.',
					body: 'Ask for a new code on your PC and scan it.'
				};
			case 'ended':
				return {
					dot: '',
					title: 'Your PC ended this session.',
					body: 'Scan a new code on your PC to start again.'
				};
			case 'offline':
				return {
					dot: 'bad',
					title: "You're offline.",
					body: 'Pagedrop reconnects as soon as you are back online.'
				};
			case 'error':
				return {
					dot: 'bad',
					title: 'This session stopped.',
					body:
						view.reason === 'expired'
							? 'It was open for a long time. Scan a new code on your PC.'
							: 'Scan the code on your PC again.'
				};
			case 'invalid':
				return {
					dot: 'bad',
					title: 'This link is incomplete.',
					body: 'Scan the code on your PC again. The camera app opens the full link.'
				};
			case 'unsupported':
				return {
					dot: 'bad',
					title: "This browser can't run Pagedrop.",
					body: `Open the link in Safari or Chrome. Missing: ${view.missing.join(', ')}.`
				};
		}
	});
</script>

<svelte:head>
	<title>Pagedrop</title>
	<meta name="robots" content="noindex" />
	<meta name="referrer" content="no-referrer" />
</svelte:head>

<div class="phone">
	<header class="top"><Mark /></header>
	<main>
		<p class="label">Phone</p>
		<div class="state" role="status" aria-live="polite" data-testid="phone-status">
			<p class="title"><span class="dot {copy.dot}"></span>{copy.title}</p>
			{#if copy.body}<p class="muted">{copy.body}</p>{/if}
		</div>
		{#if view.s === 'direct-failed'}
			<button class="btn btn-primary wide" type="button" onclick={() => session?.retry()}>
				Try again
			</button>
		{/if}
	</main>
</div>

<style>
	.phone {
		min-height: 100dvh;
		display: flex;
		flex-direction: column;
		max-width: 560px;
		margin: 0 auto;
		border-left: 1px solid var(--line);
		border-right: 1px solid var(--line);
	}
	.top {
		padding: 14px 20px;
		border-bottom: 1px solid var(--line);
	}
	main {
		padding: 28px 20px;
		display: flex;
		flex-direction: column;
		gap: 16px;
	}
	.state {
		display: grid;
		gap: 8px;
	}
	.title {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 22px;
		font-weight: 500;
		letter-spacing: -0.02em;
	}
	.wide {
		width: 100%;
		height: 52px;
	}
</style>
