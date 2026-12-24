<script lang="ts">
	import { onMount } from 'svelte';
	import Mark from '#lib/ui/Mark.svelte';
	import { PhoneController, type PhonePage } from '#lib/phone/phone.svelte.js';

	const phone = new PhoneController();
	let retakeId: string | null = null;
	let retakeInput: HTMLInputElement | undefined = $state();

	onMount(() => {
		void phone.init();
		return () => phone.destroy();
	});

	const view = $derived(phone.view);

	const copy = $derived.by((): { dot: string; title: string; body?: string; short: string } => {
		switch (view.s) {
			case 'connecting':
				return { dot: 'warn', title: 'Connecting to your PC…', short: 'Connecting' };
			case 'pc-missing':
				return {
					dot: 'bad',
					title: "Can't find your PC.",
					body: 'Check the Pagedrop tab is still open on your computer. If it shows a new code, scan that one. You can keep taking photos; they wait here.',
					short: 'PC not found'
				};
			case 'pairing':
				return { dot: 'warn', title: 'Linking with your PC…', short: 'Linking' };
			case 'connected':
				return view.via === 'relay'
					? {
							dot: 'live',
							title: 'Connected through the relay.',
							body: "Pages are encrypted on this phone before they leave. The relay can't read them and keeps nothing.",
							short: 'Relay'
						}
					: { dot: 'live', title: 'Connected to your PC.', short: 'Connected' };
			case 'reconnecting':
				return {
					dot: 'warn',
					title: 'Reconnecting…',
					body: 'Your pages are safe on this phone.',
					short: 'Reconnecting'
				};
			case 'direct-failed':
				return {
					dot: 'bad',
					title: "Can't reach your PC directly.",
					body: 'This happens on mobile data and some guest or office Wi-Fi. Join the Wi-Fi your PC uses and try again, or send through the relay: pages stay encrypted end to end and the relay keeps nothing.',
					short: 'No direct link'
				};
			case 'refused':
				return {
					dot: 'bad',
					title: 'This code belongs to another phone.',
					body: 'Ask for a new code on your PC and scan it.',
					short: 'Refused'
				};
			case 'ended':
				return {
					dot: '',
					title: 'Your PC ended this session.',
					body: 'Scan a new code on your PC to start again.',
					short: 'Ended'
				};
			case 'offline':
				return {
					dot: 'bad',
					title: "You're offline.",
					body: 'Keep taking photos; they send when you are back online.',
					short: 'Offline'
				};
			case 'error':
				return {
					dot: 'bad',
					title: 'This session stopped.',
					body:
						view.reason === 'expired'
							? 'It was open for a long time. Scan a new code on your PC.'
							: 'Scan the code on your PC again.',
					short: 'Stopped'
				};
			case 'invalid':
				return {
					dot: 'bad',
					title: 'This link is incomplete.',
					body: 'Scan the code on your PC again. The camera app opens the full link.',
					short: 'No code'
				};
			case 'no-pairing':
				return {
					dot: 'bad',
					title: "Pairing isn't set up on this site yet.",
					body: "This copy of Pagedrop was built without a pairing server, so this phone can't reach your PC.",
					short: 'No pairing'
				};
			case 'unsupported':
				return {
					dot: 'bad',
					title: "This browser can't run Pagedrop.",
					body: `Open the link in Safari or Chrome. Missing: ${view.missing.join(', ')}.`,
					short: 'Unsupported'
				};
		}
	});

	function statusText(p: PhonePage): string {
		switch (p.status) {
			case 'waiting':
				return 'Waiting to send';
			case 'sending':
				return `Sending ${Math.round(p.progress * 100)}%`;
			case 'sent':
				return 'On your PC';
			case 'failed':
				return 'Not sent';
		}
	}

	async function onPick(e: Event) {
		const input = e.currentTarget as HTMLInputElement;
		const files = input.files;
		if (files?.length) await phone.addFiles(files, retakeId ?? undefined);
		retakeId = null;
		input.value = '';
	}

	function retake(id: string) {
		retakeId = id;
		retakeInput?.click();
	}
</script>

<svelte:head>
	<title>Pagedrop</title>
	<meta name="robots" content="noindex" />
	<meta name="referrer" content="no-referrer" />
</svelte:head>

<div class="phone">
	<header class="top">
		<Mark />
		{#if phone.canCapture}
			<span class="pill" data-testid="phone-pill">
				<span class="dot {copy.dot}"></span>{copy.short}
			</span>
		{/if}
	</header>

	<main>
		<div class="state" role="status" aria-live="polite" data-testid="phone-status">
			<p class="title"><span class="dot {copy.dot}"></span>{copy.title}</p>
			{#if copy.body}<p class="muted">{copy.body}</p>{/if}
			{#if phone.cleared}
				{@const c = phone.cleared}
				<div class="cleared" data-testid="phone-cleared">
					{#if c.failed}
						<p>This phone's storage couldn't be cleared.</p>
						<p class="muted">
							To remove the photos, clear this site's data in your browser settings.
						</p>
					{:else}
						<p>Your photos were removed from this phone.</p>
						{#if c.unsent}
							<p class="muted">
								{c.unsent === c.count
									? c.count === 1
										? "It hadn't reached your PC yet."
										: 'None of them had reached your PC yet.'
									: `${c.unsent} of ${c.count} hadn't reached your PC yet.`}
							</p>
						{/if}
					{/if}
				</div>
			{/if}
		</div>
		{#if view.s === 'direct-failed'}
			<div class="choices">
				<button class="btn wide" type="button" onclick={() => phone.session?.retry()}>
					Try again
				</button>
				<button
					class="btn btn-primary wide"
					type="button"
					onclick={() => phone.session?.useRelay()}
				>
					Use the relay
				</button>
			</div>
		{/if}

		{#if phone.retakeRequest}
			{@const n = phone.pages.findIndex((p) => p.id === phone.retakeRequest) + 1}
			<div class="request" role="alert">
				<p>Your PC asked you to retake page {n}.</p>
				<button
					class="btn btn-primary"
					type="button"
					onclick={() => phone.retakeRequest && retake(phone.retakeRequest)}
				>
					Retake page {n}
				</button>
			</div>
		{/if}

		{#if phone.canCapture}
			<section class="pages" aria-labelledby="pages-title">
				<div class="pages-head">
					<p class="label" id="pages-title">Pages</p>
					<p class="label" data-testid="page-count">
						{phone.pages.length}
						{phone.pages.length === 1 ? 'page' : 'pages'}
					</p>
				</div>
				{#if phone.pages.length === 0 && !phone.preparing}
					<div class="empty">
						<p>No pages yet.</p>
						<p class="muted">Take a photo of your first page. Hold the phone above it, flat.</p>
					</div>
				{:else}
					<ol class="list" data-testid="page-list">
						{#each phone.pages as p, i (p.id)}
							<li class="page" data-testid="page">
								<img src={p.url} alt="Page {i + 1}" width="56" height="72" />
								<div class="meta">
									<p class="name">Page {i + 1}</p>
									<p class="mono small {p.status}">{statusText(p)}</p>
									{#if p.status === 'sending'}
										<div
											class="bar"
											role="progressbar"
											aria-label="Sending page {i + 1}"
											aria-valuenow={Math.round(p.progress * 100)}
											aria-valuemin="0"
											aria-valuemax="100"
										>
											<span style="width: {p.progress * 100}%"></span>
										</div>
									{/if}
								</div>
								<div class="actions">
									<button
										class="btn small-btn"
										type="button"
										onclick={() => retake(p.id)}
										aria-label="Retake page {i + 1}"
									>
										Retake
									</button>
									<button
										class="btn small-btn"
										type="button"
										onclick={() => void phone.remove(p.id)}
										aria-label="Delete page {i + 1}"
									>
										Delete
									</button>
								</div>
							</li>
						{/each}
						{#if phone.preparing}
							<li class="page preparing" aria-live="polite">
								<div class="thumb-skeleton"></div>
								<p class="muted">Preparing photo…</p>
							</li>
						{/if}
					</ol>
				{/if}
				{#if phone.error}
					<p class="notice" role="alert">{phone.error}</p>
				{/if}
				{#if phone.ephemeral}
					<p class="notice">
						This browser blocks storage, so pages are lost if you reload before they reach your PC.
					</p>
				{/if}
			</section>
		{/if}
	</main>

	{#if phone.canCapture}
		<div class="bar-bottom">
			<label class="btn btn-primary take">
				<input
					class="visually-hidden"
					type="file"
					accept="image/*"
					capture="environment"
					onchange={onPick}
					data-testid="camera-input"
				/>
				<svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
					<rect x="1.5" y="4.5" width="15" height="11" fill="none" stroke="currentColor" />
					<circle cx="9" cy="10" r="3" fill="none" stroke="currentColor" />
					<path d="M6 4.5l1.2-2h3.6l1.2 2" fill="none" stroke="currentColor" />
				</svg>
				Take photo
			</label>
			<label class="btn from">
				<input
					class="visually-hidden"
					type="file"
					accept="image/*"
					multiple
					onchange={onPick}
					data-testid="library-input"
				/>
				From photos
			</label>
			<input
				bind:this={retakeInput}
				class="visually-hidden"
				type="file"
				accept="image/*"
				capture="environment"
				onchange={onPick}
				tabindex="-1"
				aria-hidden="true"
				data-testid="retake-input"
			/>
		</div>
	{/if}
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
		display: flex;
		align-items: center;
		justify-content: space-between;
		padding: 14px 20px;
		border-bottom: 1px solid var(--line);
	}
	main {
		flex: 1;
		padding: 24px 20px 120px;
		display: flex;
		flex-direction: column;
		gap: 20px;
	}
	.state {
		display: grid;
		gap: 8px;
	}
	.title {
		display: flex;
		align-items: center;
		gap: 10px;
		font-size: 20px;
		font-weight: 500;
		letter-spacing: -0.02em;
	}
	.choices {
		display: grid;
		gap: 8px;
	}
	.wide {
		width: 100%;
		height: 52px;
	}
	.pages {
		display: grid;
		gap: 12px;
	}
	.pages-head {
		display: flex;
		justify-content: space-between;
	}
	.empty {
		border: 1px dashed var(--line-strong);
		padding: 28px 20px;
		display: grid;
		gap: 6px;
	}
	.empty p:first-child {
		font-weight: 500;
	}
	.list {
		list-style: none;
		margin: 0;
		padding: 0;
		border-top: 1px solid var(--line);
	}
	.page {
		display: flex;
		align-items: center;
		gap: 12px;
		padding: 10px 0;
		border-bottom: 1px solid var(--line);
	}
	.page img {
		width: 56px;
		height: 72px;
		object-fit: cover;
		background: var(--card);
		border: 1px solid var(--line);
		flex: none;
	}
	.meta {
		flex: 1;
		min-width: 0;
		display: grid;
		gap: 2px;
	}
	.name {
		font-weight: 500;
	}
	.small {
		font-size: 12px;
		color: var(--muted);
	}
	.small.sent {
		color: var(--accent);
	}
	.small.failed {
		color: var(--danger);
	}
	.bar {
		height: 2px;
		background: var(--line);
		margin-top: 4px;
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--accent-fill);
	}
	.actions {
		display: flex;
		gap: 6px;
	}
	.small-btn {
		height: 36px;
		padding: 0 10px;
		font-size: 13px;
	}
	.preparing {
		color: var(--muted);
	}
	.thumb-skeleton {
		width: 56px;
		height: 72px;
		background: var(--card);
		border: 1px dashed var(--line-strong);
	}
	.cleared {
		display: grid;
		gap: 4px;
		margin-top: 8px;
		padding-top: 12px;
		border-top: 1px solid var(--line);
	}
	.request {
		display: grid;
		gap: 10px;
		padding: 14px;
		border: 1px solid var(--accent);
	}
	.notice {
		border-left: 2px solid var(--accent);
		padding: 6px 12px;
		font-size: 14px;
		color: var(--muted);
	}
	.bar-bottom {
		position: sticky;
		bottom: 0;
		display: flex;
		gap: 10px;
		padding: 12px 20px calc(12px + env(safe-area-inset-bottom));
		background: color-mix(in srgb, var(--bg) 92%, transparent);
		backdrop-filter: blur(8px);
		border-top: 1px solid var(--line);
	}
	.take {
		flex: 1;
		height: 56px;
		font-size: 16px;
	}
	.from {
		height: 56px;
	}
	.bar-bottom label:focus-within {
		outline: 2px solid var(--focus);
		outline-offset: 2px;
	}
</style>
