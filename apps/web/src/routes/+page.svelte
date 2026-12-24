<script lang="ts">
	import { asset, resolve } from '$app/paths';
	import PixelPage from '#lib/landing/PixelPage.svelte';
	import Stage from '#lib/landing/Stage.svelte';
	import { pairingAvailable } from '#lib/signal.js';
	import Mark from '#lib/ui/Mark.svelte';
	import Plus from '#lib/ui/Plus.svelte';
	import ThemeToggle from '#lib/ui/ThemeToggle.svelte';

	const repo = 'https://github.com/EzraBuild/pagedrop';
	const app = resolve('/app');

	const steps = [
		{
			title: 'Scan the code',
			text: "Open Pagedrop on your computer and point your phone's camera at the code. The link opens in the phone's browser."
		},
		{
			title: 'Take photos',
			text: 'Use the camera, or pick photos you already have. Each page shows up on your computer in a second or two.'
		},
		{
			title: 'Download the PDF',
			text: 'Pages are straightened to their real shape, shadows are removed and the text is made searchable. Reorder, rotate or retake first if you like.'
		}
	];

	const different = [
		{
			title: 'Open source',
			text: 'Read the code, run it yourself, and check what it does with your pages.'
		},
		{
			title: 'Straight from phone to PC',
			text: 'Pages travel over a direct, encrypted link between your two devices. No server in between, unless you choose the relay.'
		},
		{
			title: 'Searchable, in Amharic too',
			text: 'Text recognition runs on your computer, in English, Amharic or both, so you can search and copy text in the PDF.'
		},
		{
			title: 'Measured scan quality',
			text: 'Finding the page is tested on a public set of photos in every build, and the numbers are published below.'
		}
	];

	const privacy = [
		{
			what: 'Your pages',
			where:
				'Straight from your phone to your computer, over an encrypted WebRTC link between the two.',
			who: 'Only your two devices.'
		},
		{
			what: 'The key',
			where:
				'Inside the code you scan, after the # in the link. Browsers never send that part to a server.',
			who: 'Only your two devices.'
		},
		{
			what: 'Pairing',
			where:
				"Pagedrop's server introduces the two devices. It sees a room number made from the key (not the key), setup messages sealed with the key, and your devices' internet addresses. It keeps no messages; a room only remembers how much it forwarded, and forgets that a day after it closes.",
			who: 'The pairing server, which cannot read the messages.'
		},
		{
			what: 'Finding a direct path',
			where:
				"Your devices ask a public STUN server (Cloudflare's and Google's) for their own internet address.",
			who: 'Those servers see your internet address, nothing else.'
		},
		{
			what: 'The relay',
			where:
				"Only if a direct link fails and you choose it. Pages go through Pagedrop's server, sealed with the key from the code. It stores nothing and stops at 1 GB or 6 hours per session.",
			who: 'Only your two devices can read them.'
		},
		{
			what: 'Downloads',
			where:
				'This site (about 120 KB to start), and the first time you export searchable text, the text reader: about 7 MB, plus 2.4 MB for Amharic. All from this site. No CDNs, no analytics, no cookies.',
			who: 'Only this site serves them.'
		},
		{
			what: 'Storage',
			where:
				"Pages stay in this browser's storage on your computer until you delete them or clear them all; the phone deletes its copies too. When the session ends, the phone deletes every photo it took.",
			who: 'Only you, on your devices.'
		}
	];

	const numbers = [
		{
			n: '34/36',
			label: 'pages found',
			text: 'Synthetic test photos where every corner lands within 2% of the truth: dark and white tables, hard shadows, receipts, landscape pages, low light, a busy desk. The two misses are curled pages.'
		},
		{
			n: '<1%',
			label: 'shape error',
			text: 'Pages come out in their real proportions, worked out from the camera geometry, then snapped to A4 or Letter when within 3%.'
		},
		{
			n: '0.7 s',
			label: 'per 12 MP page',
			text: 'To find, straighten and clean a full phone photo, measured in CI. The budget is 1.5 s.'
		},
		{
			n: '6 KB',
			label: 'page finder',
			text: 'Plain TypeScript, gzipped. The same test with jscanify’s method finds 26/36, and classic OpenCV 23/36, at 3.8 MB.'
		}
	];

	const faq = [
		{
			q: 'Do I need to install anything?',
			a: 'No. Pagedrop runs in the browser on both devices. You can install it as an app on your computer if you like, and it then opens offline.'
		},
		{
			q: 'Which phones and computers?',
			a: 'It is made for iPhone (Safari) and Android (Chrome), with Chrome, Edge or Firefox on the computer.'
		},
		{
			q: "What if my phone and computer can't connect directly?",
			a: 'On mobile data, guest Wi-Fi and some office networks a direct link isn’t possible. Pagedrop tells you, and offers two ways on: join the same Wi-Fi, or use the relay, which is still end-to-end encrypted.'
		},
		{
			q: 'Does it work offline?',
			a: 'After your first visit, the computer opens your pages, edits them and exports offline. Pairing a phone needs the internet.'
		},
		{
			q: 'How many pages?',
			a: 'Up to 100 in one session. The PDF is A4 or Letter, picked from the shape of each page; receipts keep their length.'
		},
		{
			q: 'What does it cost?',
			a: 'Nothing. No account, no ads, no watermark.'
		}
	];
</script>

<svelte:head>
	<title>Pagedrop: scan with your phone, the PDF lands on your PC</title>
	<meta
		name="description"
		content="Scan documents with your phone and get a searchable PDF on your computer. Open source, straight from phone to PC, no app, no account."
	/>
</svelte:head>

<div class="page">
	<header class="top">
		<div class="bar">
			<Mark />
			<nav aria-label="Sections">
				<a href="#how">How it works</a>
				<a href="#privacy">Privacy</a>
				<a href="#quality">Quality</a>
				<a href="#faq">FAQ</a>
			</nav>
			<div class="actions">
				<ThemeToggle />
				<a class="icon-link" href={repo} aria-label="Pagedrop on GitHub">
					<svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true">
						<path
							fill="currentColor"
							d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27.68 0 1.36.09 2 .27 1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.013 8.013 0 0016 8c0-4.42-3.58-8-8-8z"
						/>
					</svg>
				</a>
				<a class="btn btn-primary small" href={app}>Open Pagedrop</a>
			</div>
		</div>
	</header>

	<main class="frame">
		<section class="hero" aria-labelledby="hero-title">
			<Plus pos="tl" /><Plus pos="tr" />
			<div class="intro">
				<p class="tag mono"><span class="square"></span>Open source · No app · No account</p>
				<h1 id="hero-title">
					Scan with your phone. <span class="dim">The PDF lands on your PC.</span>
				</h1>
				<p class="lede">
					Point your phone at a code on your computer and take photos. Each page goes straight to
					your computer, gets straightened and cleaned up there, and comes out as a searchable PDF,
					in English or Amharic.
				</p>
				<div class="cta">
					<a class="btn btn-primary" href={app}>Open Pagedrop</a>
					<a class="btn" href={repo}>Read the code</a>
				</div>
				<p class="mono note">Open it on your computer. Your phone joins by scanning the code.</p>
				{#if !pairingAvailable}
					<p class="mono note preview" data-testid="preview-note">
						Preview: pairing isn't live on this site yet, so phones can't connect.
					</p>
				{/if}
			</div>
			<Stage />
		</section>

		<figure class="real">
			<figcaption class="label">The real app, on a computer and a phone</figcaption>
			<div class="shots">
				<div class="pc">
					<img
						src={asset('landing/pc.webp')}
						width="1600"
						height="1000"
						alt="Pagedrop on a computer: connected to a phone, six pages straightened and cleaned, with export options below."
						loading="lazy"
					/>
				</div>
				<div class="phone">
					<img
						src={asset('landing/phone.webp')}
						width="540"
						height="1200"
						alt="Pagedrop on the phone: the pages taken so far, each marked On your PC."
						loading="lazy"
					/>
				</div>
			</div>
		</figure>

		<section id="how" class="section" aria-labelledby="how-title">
			<div class="head">
				<p class="label">01 · How it works</p>
				<h2 id="how-title">
					Three steps. <span class="dim">Nothing to install on either side.</span>
				</h2>
			</div>
			<div class="how">
				<ol class="steps">
					{#each steps as step, i (step.title)}
						<li>
							<span class="mono n">0{i + 1}</span>
							<div>
								<h3>{step.title}</h3>
								<p class="muted">{step.text}</p>
							</div>
						</li>
					{/each}
				</ol>
				<div class="before-after">
					<figure>
						<img
							src={asset('landing/before.webp')}
							width="800"
							height="600"
							loading="lazy"
							alt="A page tilted on a dark table, as the phone took it."
						/>
						<figcaption class="mono">Photo from the phone</figcaption>
					</figure>
					<figure>
						<img
							src={asset('landing/after.webp')}
							width="566"
							height="800"
							loading="lazy"
							alt="The same page after Pagedrop: straight, A4-shaped, on a clean white background."
						/>
						<figcaption class="mono">Page in the PDF</figcaption>
					</figure>
				</div>
			</div>
		</section>

		<section class="section" aria-labelledby="diff-title">
			<div class="head">
				<p class="label">02 · What's different</p>
				<h2 id="diff-title">
					Other tools do the QR trick. <span class="dim">Here is what they don't do.</span>
				</h2>
			</div>
			<div class="grid4">
				{#each different as d, i (d.title)}
					<div class="cell">
						<span class="mono n">0{i + 1}</span>
						<h3>{d.title}</h3>
						<p class="muted">{d.text}</p>
					</div>
				{/each}
			</div>
		</section>

		<section id="privacy" class="section" aria-labelledby="privacy-title">
			<div class="head">
				<p class="label">03 · Privacy</p>
				<h2 id="privacy-title">What goes where. <span class="dim">In plain words.</span></h2>
			</div>
			<div class="table-wrap">
				<table>
					<thead>
						<tr>
							<th scope="col" class="label">What</th>
							<th scope="col" class="label">Where it goes</th>
							<th scope="col" class="label">Who can see it</th>
						</tr>
					</thead>
					<tbody>
						{#each privacy as row (row.what)}
							<tr>
								<th scope="row">{row.what}</th>
								<td class="muted">{row.where}</td>
								<td>{row.who}</td>
							</tr>
						{/each}
					</tbody>
				</table>
			</div>
		</section>

		<section id="quality" class="section" aria-labelledby="quality-title">
			<div class="head">
				<p class="label">04 · Quality</p>
				<h2 id="quality-title">
					Measured, not claimed. <span class="dim">On a public test set.</span>
				</h2>
			</div>
			<div class="grid4">
				{#each numbers as s (s.label)}
					<div class="cell">
						<p class="stat">{s.n}</p>
						<p class="mono stat-label">{s.label}</p>
						<p class="muted">{s.text}</p>
					</div>
				{/each}
			</div>
			<p class="mono foot-note">
				Next: a set of 30 real phone photos, scored the same way and published here.
				<a href="{repo}/blob/main/docs/spikes/02-edges.md">How it's measured</a>
			</p>
		</section>

		<section id="faq" class="section" aria-labelledby="faq-title">
			<div class="head">
				<p class="label">05 · Questions</p>
				<h2 id="faq-title">Short answers. <span class="dim">The code has the long ones.</span></h2>
			</div>
			<dl class="faq">
				{#each faq as f (f.q)}
					<div>
						<dt>{f.q}</dt>
						<dd class="muted">{f.a}</dd>
					</div>
				{/each}
			</dl>
		</section>

		<section class="closing" aria-labelledby="closing-title">
			<Plus pos="bl" /><Plus pos="br" />
			<PixelPage />
			<h2 id="closing-title">Got a stack of paper? <span class="dim">Open Pagedrop.</span></h2>
			<div class="cta">
				<a class="btn btn-primary" href={app}>Open Pagedrop</a>
				<a class="btn" href={repo}>Read the code</a>
			</div>
		</section>
	</main>

	<footer class="foot">
		<div class="bar mono">
			<span>Pagedrop · open source</span>
			<a href={repo}>GitHub</a>
		</div>
	</footer>
</div>

<style>
	/* Crosshairs sit on the frame's edges; clip them only where the window ends. */
	.page {
		overflow-x: clip;
	}
	.top {
		position: sticky;
		top: 0;
		z-index: 10;
		border-bottom: 1px solid var(--line);
		background: color-mix(in srgb, var(--bg) 88%, transparent);
		backdrop-filter: blur(10px);
	}
	.bar {
		max-width: 1200px;
		margin: 0 auto;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 16px;
		padding: 0 24px;
		height: 60px;
		border-inline: 1px solid var(--line);
	}
	nav {
		display: flex;
		gap: 28px;
		font-size: 14px;
	}
	nav a,
	.foot a {
		color: var(--muted);
		text-decoration: none;
	}
	nav a:hover,
	.foot a:hover {
		color: var(--fg);
	}
	.actions {
		display: flex;
		align-items: center;
		gap: 8px;
	}
	.icon-link {
		display: grid;
		place-items: center;
		width: 36px;
		height: 36px;
		color: var(--muted);
	}
	.icon-link:hover {
		color: var(--fg);
	}
	.btn.small {
		height: 36px;
		padding: 0 14px;
		font-size: 14px;
	}

	.frame {
		max-width: 1200px;
		margin: 0 auto;
		border-inline: 1px solid var(--line);
	}
	.hero {
		position: relative;
		display: grid;
		grid-template-columns: minmax(0, 1fr) minmax(0, 1.2fr);
		border-bottom: 1px solid var(--line);
	}
	.intro {
		align-self: center;
		padding: 72px 40px 72px 48px;
	}
	.hero :global(.stage) {
		border-left: 1px solid var(--line);
	}
	.tag {
		display: inline-flex;
		align-items: center;
		gap: 8px;
		margin: 0;
		padding: 4px 10px;
		border: 1px solid var(--line);
		font-size: 12px;
		color: var(--muted);
	}
	.square {
		width: 6px;
		height: 6px;
		background: var(--accent-fill);
	}
	h1 {
		margin-top: 28px;
		font-size: clamp(40px, 4.4vw, 62px);
		line-height: 1.02;
		letter-spacing: -0.045em;
		font-weight: 500;
		text-wrap: balance;
	}
	.lede {
		margin-top: 24px;
		max-width: 520px;
		font-size: 17px;
		color: var(--muted);
		text-wrap: pretty;
	}
	.cta {
		display: flex;
		flex-wrap: wrap;
		gap: 12px;
		margin-top: 36px;
	}
	.note {
		margin-top: 16px;
		font-size: 12px;
		color: var(--subtle);
	}
	.note.preview {
		margin-top: 6px;
		color: var(--muted);
	}

	.real {
		margin: 0;
		padding: 0 48px;
		border-bottom: 1px solid var(--line);
	}
	.real figcaption {
		padding: 20px 0;
	}
	.shots {
		position: relative;
	}
	img {
		display: block;
		width: 100%;
		height: auto;
	}
	.pc {
		border: 1px solid var(--line-strong);
		border-bottom: none;
		padding: 8px 8px 0;
		background: var(--card);
	}
	.phone {
		position: absolute;
		right: 4%;
		bottom: 0;
		width: 22%;
		border: 1px solid var(--line-strong);
		border-bottom: none;
		padding: 6px 6px 0;
		background: var(--card);
		box-shadow: 0 0 0 8px var(--bg);
	}

	.section {
		border-bottom: 1px solid var(--line);
	}
	.head {
		padding: 64px 48px 40px;
	}
	h2 {
		margin-top: 14px;
		max-width: 760px;
		font-size: clamp(28px, 4vw, 44px);
		line-height: 1.08;
		letter-spacing: -0.03em;
		font-weight: 500;
		text-wrap: balance;
	}
	h3 {
		font-size: 17px;
		font-weight: 500;
		letter-spacing: -0.01em;
	}
	.n {
		font-size: 13px;
		color: var(--subtle);
	}

	.how {
		display: grid;
		grid-template-columns: 2fr 3fr;
		border-top: 1px solid var(--line);
	}
	.steps {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.steps li {
		display: flex;
		gap: 20px;
		padding: 28px 48px;
	}
	.steps li + li {
		border-top: 1px solid var(--line);
	}
	.steps p {
		margin-top: 6px;
	}
	figure {
		margin: 0;
	}
	.before-after {
		display: grid;
		grid-template-columns: 4fr 3fr;
		gap: 16px;
		align-items: end;
		padding: 32px;
		border-left: 1px solid var(--line);
		background: var(--card);
	}
	.before-after img {
		border: 1px solid var(--line-strong);
	}
	figcaption {
		margin-top: 10px;
		font-size: 12px;
		color: var(--subtle);
		text-transform: uppercase;
		letter-spacing: 0.08em;
	}

	.grid4 {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		border-top: 1px solid var(--line);
	}
	.cell {
		padding: 32px 28px 36px;
	}
	.cell + .cell {
		border-left: 1px solid var(--line);
	}
	.cell h3 {
		margin-top: 18px;
	}
	.cell p {
		margin-top: 8px;
	}
	.stat {
		font-size: 44px;
		line-height: 1;
		letter-spacing: -0.04em;
		font-weight: 500;
		color: var(--fg);
	}
	.cell .stat-label {
		margin-top: 10px;
		font-size: 12px;
		text-transform: uppercase;
		letter-spacing: 0.08em;
		color: var(--accent);
	}
	.foot-note {
		margin: 0;
		padding: 20px 48px;
		border-top: 1px solid var(--line);
		font-size: 12px;
		color: var(--subtle);
	}
	.foot-note a {
		color: var(--fg);
		margin-left: 8px;
	}

	.table-wrap {
		border-top: 1px solid var(--line);
		overflow-x: auto;
	}
	table {
		width: 100%;
		border-collapse: collapse;
		font-size: 15px;
	}
	th,
	td {
		text-align: left;
		vertical-align: top;
		padding: 20px 24px;
		border-bottom: 1px solid var(--line);
	}
	thead th {
		padding-top: 16px;
		padding-bottom: 16px;
	}
	tbody tr:last-child th,
	tbody tr:last-child td {
		border-bottom: none;
	}
	th:first-child {
		padding-left: 48px;
		width: 22%;
	}
	tbody th {
		font-weight: 500;
	}
	td:last-child {
		width: 26%;
		padding-right: 48px;
	}

	.faq {
		display: grid;
		grid-template-columns: 1fr 1fr;
		margin: 0;
		border-top: 1px solid var(--line);
	}
	.faq div {
		padding: 28px 48px;
		border-bottom: 1px solid var(--line);
	}
	.faq div:nth-child(odd) {
		border-right: 1px solid var(--line);
	}
	.faq div:nth-last-child(-n + 2) {
		border-bottom: none;
	}
	dt {
		font-weight: 500;
	}
	dd {
		margin: 8px 0 0;
	}

	.closing {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		padding: 56px 48px 72px;
		text-align: center;
	}
	.closing h2 {
		margin: 20px auto 0;
	}
	.closing .cta {
		justify-content: center;
		margin-top: 28px;
	}

	.foot {
		border-top: 1px solid var(--line);
	}
	.foot .bar {
		font-size: 12px;
		color: var(--subtle);
	}

	@media (max-width: 1023px) {
		nav {
			display: none;
		}
		.hero {
			grid-template-columns: 1fr;
		}
		.intro {
			padding: 64px 48px 56px;
		}
		h1 {
			font-size: clamp(40px, 7vw, 68px);
		}
		.hero :global(.stage) {
			border-left: none;
			border-top: 1px solid var(--line);
		}
		.how {
			grid-template-columns: 1fr;
		}
		.before-after {
			border-left: none;
			border-top: 1px solid var(--line);
		}
		.grid4 {
			grid-template-columns: 1fr 1fr;
		}
		.cell:nth-child(3) {
			border-left: none;
		}
		.cell:nth-child(n + 3) {
			border-top: 1px solid var(--line);
		}
	}
	@media (max-width: 640px) {
		.bar {
			padding: 0 16px;
		}
		.icon-link {
			display: none;
		}
		.intro {
			padding: 48px 20px 44px;
		}
		.lede {
			font-size: 16px;
		}
		.real {
			padding: 0 20px;
		}
		.phone {
			width: 34%;
			right: 3%;
		}
		.head {
			padding: 48px 20px 28px;
		}
		.steps li {
			padding: 24px 20px;
		}
		.before-after {
			padding: 20px;
			gap: 10px;
		}
		.grid4 {
			grid-template-columns: 1fr;
		}
		.cell {
			padding: 28px 20px;
		}
		.cell + .cell {
			border-left: none;
			border-top: 1px solid var(--line);
		}
		.foot-note {
			padding: 18px 20px;
		}
		th:first-child {
			padding-left: 20px;
		}
		td:last-child {
			padding-right: 20px;
		}
		table,
		thead,
		tbody,
		tr,
		th,
		td {
			display: block;
			width: auto;
		}
		thead {
			display: none;
		}
		tbody tr {
			padding: 18px 20px;
			border-bottom: 1px solid var(--line);
		}
		tbody th,
		tbody td,
		th:first-child,
		td:last-child {
			width: auto;
			padding: 0;
			border: none;
		}
		tbody td {
			margin-top: 6px;
		}
		tbody td:last-child {
			font-size: 14px;
		}
		.faq {
			grid-template-columns: 1fr;
		}
		.faq div {
			padding: 24px 20px;
		}
		.faq div:nth-child(odd) {
			border-right: none;
		}
		.faq div:nth-last-child(2) {
			border-bottom: 1px solid var(--line);
		}
		.closing {
			padding: 40px 20px 56px;
		}
	}
</style>
