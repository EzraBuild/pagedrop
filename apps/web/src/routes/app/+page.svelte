<script lang="ts">
	import { onMount } from 'svelte';
	import Mark from '#lib/ui/Mark.svelte';
	import Plus from '#lib/ui/Plus.svelte';
	import Qr from '#lib/ui/Qr.svelte';
	import ThemeToggle from '#lib/ui/ThemeToggle.svelte';
	import { HostController } from '#lib/session/host.svelte.js';
	import { PagesController } from '#lib/pc/pages.svelte.js';
	import PageGrid from '#lib/ui/PageGrid.svelte';
	import CornerEditor from '#lib/ui/CornerEditor.svelte';
	import LookPicker from '#lib/ui/LookPicker.svelte';
	import ExportPanel from '#lib/ui/ExportPanel.svelte';
	import type { EnhanceMode, Quad } from '@pagedrop/scan';
	import { missingFeatures } from '#lib/support.js';
	import { pairingAvailable } from '#lib/signal.js';

	const host = new HostController();
	const pages = new PagesController();
	host.onTransport = (t) => pages.attach(t);
	let missing = $state<string[]>([]);
	let now = $state(Date.now());
	let copied = $state(false);
	let editing = $state<string | null>(null);
	const editingIndex = $derived(pages.pages.findIndex((p) => p.id === editing));

	onMount(() => {
		missing = missingFeatures();
		if (missing.length) return;
		void pages.restore().then(() => (pairingAvailable ? host.init(location.origin) : undefined));
		const tick = setInterval(() => (now = Date.now()), 1000);
		return () => {
			clearInterval(tick);
			host.destroy();
			pages.destroy();
		};
	});

	const hs = $derived(host.state);
	const remaining = $derived(
		hs.s === 'waiting' ? Math.max(0, Math.round((hs.expiresAt - now) / 1000)) : 0
	);
	const countdown = $derived(
		`${Math.floor(remaining / 60)}:${String(remaining % 60).padStart(2, '0')}`
	);

	/** Pages the phone announced whose full photo hasn't arrived yet. */
	const incoming = $derived(pages.pages.filter((p) => !p.full).length);

	/** Pages are going through the relay: the privacy copy must say so. */
	const onRelay = $derived(hs.s === 'connected' && hs.via === 'relay');

	const status = $derived.by(() => {
		if (!pairingAvailable) return { dot: 'bad', text: "Pairing isn't set up on this site yet" };
		switch (hs.s) {
			case 'starting':
				return { dot: '', text: 'Starting…' };
			case 'waiting':
				return { dot: '', text: 'Waiting for your phone' };
			case 'expired':
				return { dot: 'bad', text: 'Code expired' };
			case 'connecting':
				return { dot: 'warn', text: `Connecting to ${hs.phone.label}…` };
			case 'connected':
				return hs.via === 'relay'
					? { dot: 'live', text: `Connected to ${hs.phone.label} through the relay` }
					: { dot: 'live', text: `Connected to ${hs.phone.label}` };
			case 'phone-lost':
				return { dot: 'warn', text: `${hs.phone.label} disconnected` };
			case 'direct-failed':
				return { dot: 'bad', text: 'No direct connection' };
			case 'offline':
				return { dot: 'bad', text: 'Offline' };
			case 'error':
				return { dot: 'bad', text: 'Stopped' };
		}
	});

	async function copyLink() {
		try {
			await navigator.clipboard.writeText(host.phoneUrl);
			copied = true;
			setTimeout(() => (copied = false), 2000);
		} catch {
			copied = false;
		}
	}
</script>

<svelte:head>
	<title>Pagedrop</title>
	<meta name="robots" content="noindex" />
</svelte:head>

<!-- Clips the edge crosshairs at the window edge, so the page never scrolls sideways. -->
<div class="page">
	<div class="shell">
		<header class="top">
			<Mark />
			<div class="top-right">
				{#if pairingAvailable}
					<span class="pill" data-testid="mode-pill">
						<span class="dot live"></span>{onRelay ? 'Relay' : 'Direct'} · end-to-end encrypted
					</span>
				{/if}
				<ThemeToggle />
			</div>
		</header>

		{#if missing.length}
			<main class="unsupported">
				<Plus pos="tl" /><Plus pos="tr" />
				<p class="label">Unsupported browser</p>
				<h1>
					This browser can't run Pagedrop. <span class="dim">
						Try Chrome, Edge, Firefox or Safari.
					</span>
				</h1>
				<p class="muted">Missing: {missing.join(', ')}.</p>
			</main>
		{:else}
			<main class="grid">
				<section class="pair" aria-labelledby="pair-title">
					<Plus pos="tl" /><Plus pos="tr" />
					<p class="label">01 · Pair your phone</p>
					<h1 id="pair-title">
						Scan with your phone. <span class="dim">The pages land here.</span>
					</h1>

					<p class="status" role="status" aria-live="polite" data-testid="host-status">
						<span class="dot {status.dot}"></span>{status.text}
					</p>

					{#if !pairingAvailable}
						<p class="muted" data-testid="pairing-off">
							This copy of Pagedrop was built without a pairing server, so phones can't connect to
							it. Pages already on this computer still open, edit and export here.
						</p>
					{:else if hs.s === 'starting'}
						<div class="qr-slot skeleton" aria-hidden="true"></div>
					{:else if hs.s === 'waiting'}
						<div class="qr-slot">
							<Qr text={host.phoneUrl} label="QR code that opens Pagedrop on your phone" />
						</div>
						<ol class="steps">
							<li>
								<span class="n mono">01</span>Open your phone's camera and point it at the code.
							</li>
							<li>
								<span class="n mono">02</span>Tap the link. Pagedrop opens in the browser, nothing
								to install.
							</li>
							<li><span class="n mono">03</span>Take photos. Each page appears here in seconds.</li>
						</ol>
						<div class="row">
							<span class="mono muted" data-testid="countdown">Code expires in {countdown}</span>
							<button class="btn" type="button" onclick={() => void host.newCode()}>
								New code
							</button>
						</div>
						<details class="fallback">
							<summary>Can't scan the code?</summary>
							<p class="muted">Open this link on your phone:</p>
							<div class="copy">
								<input
									class="mono"
									readonly
									value={host.phoneUrl}
									aria-label="Link for your phone"
									data-testid="phone-url"
								/>
								<button class="btn" type="button" onclick={copyLink}>
									{copied ? 'Copied' : 'Copy'}
								</button>
							</div>
						</details>
					{:else if hs.s === 'expired'}
						<div class="qr-slot expired">
							<p>This code expired.</p>
							<button class="btn btn-primary" type="button" onclick={() => void host.newCode()}>
								Show a new code
							</button>
						</div>
					{:else if hs.s === 'connecting'}
						<p class="muted">Setting up a direct, encrypted link between your phone and this PC.</p>
					{:else if hs.s === 'connected' && hs.via === 'relay'}
						<p class="muted">
							Pages go through the Pagedrop relay, encrypted on your phone with the key from the QR
							code. The relay can't read them and keeps nothing.
						</p>
						<div class="row">
							<button class="btn" type="button" onclick={() => host.retryDirect()}>
								Try direct again
							</button>
							<button class="btn" type="button" onclick={() => void host.endSession()}>
								Disconnect phone
							</button>
						</div>
					{:else if hs.s === 'connected'}
						<p class="muted">
							Your phone and this PC are linked directly. Pages travel between them and nowhere
							else.
						</p>
						<div class="row">
							<button class="btn" type="button" onclick={() => void host.endSession()}>
								Disconnect phone
							</button>
						</div>
					{:else if hs.s === 'phone-lost'}
						<p class="muted">
							Waiting for it to come back. If it doesn't, open Pagedrop on your phone again: the
							same tab, or scan the code again.
						</p>
						<div class="row">
							<button class="btn" type="button" onclick={() => void host.endSession()}>
								Start over with a new code
							</button>
						</div>
					{:else if hs.s === 'direct-failed'}
						<p class="muted">
							Your phone and this PC can't reach each other directly. This happens on mobile data,
							guest Wi-Fi and some office networks. Two ways to go on:
						</p>
						<ol class="choices">
							<li>
								<span class="n mono">A</span>
								<div>
									<p>
										<strong>Same Wi-Fi.</strong> Connect your phone to the Wi-Fi this PC uses, then try
										again.
									</p>
									<button class="btn" type="button" onclick={() => host.retryDirect()}>
										Try again
									</button>
								</div>
							</li>
							<li>
								<span class="n mono">B</span>
								<div>
									<p>
										<strong>Use the relay.</strong> Pages go through the Pagedrop server, encrypted on
										your phone with the key from the QR code. The server can't read them and keeps nothing.
										Up to 1 GB per session.
									</p>
									<button class="btn btn-primary" type="button" onclick={() => host.useRelay()}>
										Use the relay
									</button>
								</div>
							</li>
						</ol>
					{:else if hs.s === 'offline' && !host.online}
						<p class="muted">
							This PC is offline. Pairing a phone needs the internet. Your pages, editing and export
							still work here, and pairing starts again when you're back online.
						</p>
					{:else if hs.s === 'offline'}
						<p class="muted">
							Can't reach the pairing server. Check this PC's internet connection; Pagedrop keeps
							trying.
						</p>
					{:else if hs.s === 'error'}
						{#if hs.reason === 'other-tab'}
							<p class="muted">
								Pagedrop is open in another tab. Use that tab, or start here instead.
							</p>
						{:else if hs.reason === 'expired'}
							<p class="muted">
								This session is more than 6 hours old, the most one session lasts.
							</p>
						{:else if hs.reason === 'ended'}
							<p class="muted">This session was ended, in this tab or another one.</p>
						{:else if hs.reason === 'room-limit'}
							<p class="muted">
								This session sent more than 1 GB through the relay, the most one session can.
							</p>
						{:else if hs.reason === 'room-full'}
							<p class="muted">Too many devices tried to join this session.</p>
						{:else}
							<p class="muted">The pairing server refused this session's code.</p>
						{/if}
						<div class="row">
							<button class="btn btn-primary" type="button" onclick={() => void host.newCode()}>
								Start here with a new code
							</button>
						</div>
					{/if}

					{#if hs.s === 'connected' && incoming}
						<p class="muted" data-testid="incoming-note">
							{incoming}
							{incoming === 1 ? 'page is' : 'pages are'} still on the way. Disconnecting the phone deletes
							its photos, these included.
						</p>
					{/if}
					{#if host.notice}
						<p class="notice" role="alert">{host.notice}</p>
					{/if}
					{#if host.ephemeral}
						<p class="notice">
							This browser blocks storage, so refreshing the page starts a new session.
						</p>
					{/if}
				</section>

				<section class="pages" aria-labelledby="pages-title">
					<Plus pos="tl" /><Plus pos="tr" />
					<div class="pages-head">
						<p class="label" id="pages-title">02 · Pages</p>
						{#if pages.pages.length}
							<LookPicker
								value={pages.look}
								onChange={(m: EnhanceMode) => pages.setLook(m)}
								label="Scan look for all pages"
							/>
							<p class="label" data-testid="pc-page-count">
								{pages.pages.length}
								{pages.pages.length === 1 ? 'page' : 'pages'}
							</p>
						{/if}
					</div>
					{#if pages.pages.length}
						<PageGrid
							pages={pages.pages}
							canRetake={hs.s === 'connected'}
							onAdjust={(id: string) => (editing = id)}
							onRetry={(id: string) => pages.retry(id)}
							onMove={(id: string, to: number) => pages.move(id, to)}
							onRotate={(id: string) => pages.rotatePage(id)}
							onRetake={(id: string) => pages.retake(id)}
							onDelete={(id: string) => pages.deletePage(id)}
						/>
					{:else}
						<div class="empty">
							<p>No pages yet.</p>
							<p class="muted">
								Take a photo on your phone and it appears here, straightened and cleaned up.
							</p>
						</div>
					{/if}
					{#if pages.repairs}
						<p class="notice">
							{pages.repairs === 1 ? 'A part' : `${pages.repairs} parts`} arrived damaged and
							{pages.repairs === 1 ? 'was' : 'were'} sent again.
						</p>
					{/if}
					{#if pages.ephemeral}
						<p class="notice">This browser blocks storage, so pages are lost if you refresh.</p>
					{/if}
					{#if pages.pages.length}
						<ExportPanel pages={pages.pages} onClearAll={() => pages.clearAll()} />
					{/if}
				</section>
			</main>
		{/if}

		{#if pages.undoable}
			<div class="undo" role="status">
				<span>{pages.undoable.label}</span>
				<button class="btn" type="button" onclick={() => pages.undoDelete()}>Undo</button>
			</div>
		{/if}
		<p class="visually-hidden" role="status" aria-live="polite">{pages.announcement}</p>

		{#if editing && editingIndex >= 0}
			<CornerEditor
				page={pages.pages[editingIndex]!}
				number={editingIndex + 1}
				onApply={(q: Quad) => editing && pages.setCorners(editing, q)}
				onClose={() => (editing = null)}
			/>
		{/if}

		<footer class="foot mono" data-testid="privacy-note">
			{#if onRelay}
				Photos go through the Pagedrop relay, sealed with the key in the code. The relay can't read
				them and keeps nothing.
			{:else}
				Photos go straight from your phone to this PC. The code holds the key; the pairing server
				never sees it.
			{/if}
		</footer>
	</div>
</div>

<style>
	.page {
		overflow-x: clip;
	}
	.shell {
		max-width: 1240px;
		margin: 0 auto;
		min-height: 100dvh;
		border-left: 1px solid var(--line);
		border-right: 1px solid var(--line);
		display: flex;
		flex-direction: column;
	}
	.top {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 14px 24px;
		border-bottom: 1px solid var(--line);
	}
	.top-right {
		display: flex;
		align-items: center;
		gap: 12px;
	}
	.grid {
		display: grid;
		grid-template-columns: minmax(340px, 440px) 1fr;
		flex: 1;
	}
	section {
		position: relative;
		padding: 32px;
		border-bottom: 1px solid var(--line);
	}
	.pair {
		border-right: 1px solid var(--line);
		display: flex;
		flex-direction: column;
		gap: 18px;
	}
	h1 {
		font-size: 30px;
	}
	.status {
		display: flex;
		align-items: center;
		gap: 10px;
		font-family: var(--font-mono);
		font-size: 13px;
	}
	.qr-slot {
		width: 100%;
		max-width: 280px;
		aspect-ratio: 1;
		margin: 8px 0 4px 8px;
	}
	.skeleton {
		background: var(--card);
		border: 1px solid var(--line);
	}
	.expired {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		justify-content: center;
		gap: 16px;
		padding: 24px;
		border: 1px dashed var(--line-strong);
	}
	.steps {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		gap: 8px;
	}
	.steps li {
		display: flex;
		gap: 12px;
	}
	.choices {
		list-style: none;
		padding: 0;
		margin: 0;
		display: grid;
		border: 1px solid var(--line);
	}
	.choices li {
		display: flex;
		gap: 12px;
		padding: 16px;
	}
	.choices li + li {
		border-top: 1px solid var(--line);
	}
	.choices p {
		margin: 0 0 12px;
		font-size: 14px;
		color: var(--muted);
	}
	.choices strong {
		color: var(--fg);
		font-weight: 500;
	}
	.n {
		color: var(--subtle);
		font-size: 13px;
		padding-top: 1px;
	}
	.row {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 12px;
	}
	.row .mono {
		font-size: 13px;
	}
	.fallback summary {
		cursor: pointer;
		color: var(--muted);
		font-size: 14px;
	}
	.fallback p {
		margin: 10px 0 8px;
		font-size: 14px;
	}
	.copy {
		display: flex;
		gap: 8px;
	}
	.copy input {
		flex: 1;
		min-width: 0;
		height: 44px;
		padding: 0 10px;
		border: 1px solid var(--line-strong);
		background: var(--card);
		color: var(--fg);
		font-size: 12px;
	}
	.notice {
		border-left: 2px solid var(--accent);
		padding: 6px 12px;
		font-size: 14px;
		color: var(--muted);
	}
	.pages {
		display: flex;
		flex-direction: column;
		gap: 18px;
	}
	.pages-head {
		display: flex;
		align-items: center;
		justify-content: space-between;
		flex-wrap: wrap;
		gap: 12px;
	}
	.pages-head .label:first-child {
		margin-right: auto;
	}
	.empty {
		flex: 1;
		min-height: 320px;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: 6px;
		text-align: center;
		border: 1px dashed var(--line);
		background-image:
			linear-gradient(var(--line) 1px, transparent 1px),
			linear-gradient(90deg, var(--line) 1px, transparent 1px);
		background-size: 48px 48px;
		background-position: -1px -1px;
	}
	.empty p:first-child {
		font-weight: 500;
	}
	.unsupported {
		position: relative;
		padding: 64px 32px;
		display: grid;
		gap: 16px;
		border-bottom: 1px solid var(--line);
	}
	.unsupported h1 {
		font-size: 36px;
		max-width: 720px;
	}
	.undo {
		position: fixed;
		left: 50%;
		bottom: 24px;
		transform: translateX(-50%);
		display: flex;
		align-items: center;
		gap: 16px;
		padding: 8px 8px 8px 16px;
		border: 1px solid var(--line-strong);
		background: var(--bg);
		font-size: 14px;
		white-space: nowrap;
		z-index: 10;
	}
	.undo .btn {
		height: 36px;
	}
	.foot {
		padding: 16px 24px;
		font-size: 12px;
		color: var(--subtle);
	}
	@media (max-width: 820px) {
		.grid {
			grid-template-columns: 1fr;
		}
		.pair {
			border-right: 0;
		}
		section {
			padding: 24px 20px;
		}
		.top {
			padding: 12px 16px;
		}
		.top-right .pill {
			display: none;
		}
	}
</style>
