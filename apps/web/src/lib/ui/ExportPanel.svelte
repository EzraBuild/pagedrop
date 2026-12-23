<script lang="ts">
	import { onMount } from 'svelte';
	import type { PcPage } from '#lib/pc/pages.svelte.js';
	import {
		type ExportProgress,
		type OcrLang,
		type PageSize,
		buildPdf,
		copyPage,
		download,
		fileStem,
		pageImage
	} from '#lib/pc/export.js';

	let { pages, onClearAll }: { pages: PcPage[]; onClearAll: () => void } = $props();

	const PREFS = 'pagedrop:export';
	let size = $state<PageSize>('auto');
	let ocr = $state<OcrLang>('eng');
	let pick = $state(1);
	let progress = $state<ExportProgress | null>(null);
	let message = $state<{ kind: 'ok' | 'error'; text: string } | null>(null);
	let controller: AbortController | null = null;

	onMount(() => {
		try {
			const saved = JSON.parse(localStorage.getItem(PREFS) ?? '{}') as {
				size?: PageSize;
				ocr?: OcrLang;
			};
			if (saved.size) size = saved.size;
			if (saved.ocr) ocr = saved.ocr;
		} catch {
			// Defaults are fine.
		}
	});

	$effect(() => {
		try {
			localStorage.setItem(PREFS, JSON.stringify({ size, ocr }));
		} catch {
			// Storage blocked: the choice lasts for this page.
		}
	});

	const ready = $derived(pages.filter((p) => p.state === 'done' && p.processed));
	const pending = $derived(pages.length - ready.length);
	const busy = $derived(progress !== null);
	const chosen = $derived(pages[Math.min(pick, pages.length) - 1]);
	const pct = $derived(progress ? Math.round((progress.done / progress.total) * 100) : 0);

	async function exportPdf() {
		message = null;
		controller = new AbortController();
		progress = { stage: 'loading', done: 0, total: ready.length };
		try {
			const blob = await buildPdf(ready, {
				size,
				ocr,
				title: 'Scan',
				signal: controller.signal,
				onProgress: (p) => (progress = p)
			});
			download(blob, `${fileStem()}.pdf`);
			message = {
				kind: 'ok',
				text: `Saved a ${ready.length}-page PDF${ocr === 'off' ? '' : ' with searchable text'}.`
			};
		} catch (err) {
			message =
				err instanceof DOMException && err.name === 'AbortError'
					? { kind: 'ok', text: 'Export cancelled.' }
					: {
							kind: 'error',
							text: `Export failed: ${err instanceof Error ? err.message : String(err)}`
						};
		} finally {
			progress = null;
			controller = null;
		}
	}

	async function savePage(type: 'jpg' | 'png') {
		if (!chosen) return;
		message = null;
		try {
			download(await pageImage(chosen, type), `${fileStem()}-page-${pick}.${type}`);
		} catch (err) {
			message = { kind: 'error', text: err instanceof Error ? err.message : String(err) };
		}
	}

	async function copy() {
		if (!chosen) return;
		message = null;
		try {
			await copyPage(chosen);
			message = { kind: 'ok', text: `Page ${pick} copied.` };
		} catch (err) {
			message = { kind: 'error', text: err instanceof Error ? err.message : String(err) };
		}
	}

	const stageText = (p: ExportProgress) =>
		p.stage === 'loading'
			? 'Loading the text reader…'
			: p.stage === 'reading'
				? `Reading text: page ${Math.min(p.total, Math.floor(p.done) + 1)} of ${p.total}`
				: 'Writing the PDF…';
</script>

<section class="export" aria-labelledby="export-title" data-testid="export">
	<p class="label" id="export-title">03 · Export</p>

	<div class="row">
		<label>
			<span class="label">Page size</span>
			<select bind:value={size} disabled={busy} data-testid="pdf-size">
				<option value="auto">Auto (A4 or Letter)</option>
				<option value="a4">A4</option>
				<option value="letter">Letter</option>
			</select>
		</label>
		<label>
			<span class="label">Searchable text</span>
			<select bind:value={ocr} disabled={busy} data-testid="pdf-ocr">
				<option value="eng">English</option>
				<option value="amh">Amharic</option>
				<option value="eng+amh">English and Amharic</option>
				<option value="off">Off (image only)</option>
			</select>
		</label>
		{#if busy}
			<button class="btn" type="button" onclick={() => controller?.abort()}>Cancel</button>
		{:else}
			<button
				class="btn btn-primary"
				type="button"
				disabled={!ready.length}
				onclick={exportPdf}
				data-testid="export-pdf"
			>
				Download PDF{ready.length
					? ` (${ready.length} ${ready.length === 1 ? 'page' : 'pages'})`
					: ''}
			</button>
		{/if}
	</div>

	{#if progress}
		<div class="progress" role="status" aria-live="polite">
			<span class="mono">{stageText(progress)}</span>
			<div
				class="bar"
				role="progressbar"
				aria-label="Export progress"
				aria-valuenow={pct}
				aria-valuemin="0"
				aria-valuemax="100"
			>
				<span style="width: {pct}%"></span>
			</div>
		</div>
	{:else if pending > 0 && pages.length}
		<p class="muted small">
			{pending}
			{pending === 1 ? 'page is' : 'pages are'} still on the way or being straightened; the PDF has the
			{ready.length} that are ready.
		</p>
	{/if}

	{#if pages.length}
		<div class="row single">
			<label>
				<span class="label">One page</span>
				<select bind:value={pick} disabled={busy} data-testid="single-page">
					{#each pages as _, i (i)}
						<option value={i + 1}>Page {i + 1}</option>
					{/each}
				</select>
			</label>
			<button
				class="btn"
				type="button"
				disabled={busy || !chosen?.processed}
				onclick={() => savePage('jpg')}
			>
				JPG
			</button>
			<button
				class="btn"
				type="button"
				disabled={busy || !chosen?.processed}
				onclick={() => savePage('png')}
			>
				PNG
			</button>
			<button class="btn" type="button" disabled={busy || !chosen?.processed} onclick={copy}>
				Copy image
			</button>
		</div>
	{/if}

	{#if message}
		<p
			class={message.kind === 'error' ? 'error' : 'ok'}
			role={message.kind === 'error' ? 'alert' : 'status'}
		>
			{message.text}
		</p>
	{/if}
	<p class="muted small">
		Text reading runs on this computer. The first time, it loads about 7 MB from this site (the
		reader and English); Amharic adds 2.4 MB. After that it works offline.
	</p>

	<div class="finish">
		<p class="muted small">
			Finished with these pages? Clear them from this computer and from your phone.
		</p>
		<button
			class="btn"
			type="button"
			disabled={busy}
			onclick={() => {
				message = null;
				onClearAll();
			}}
			data-testid="clear-all"
		>
			Clear all pages
		</button>
	</div>
</section>

<style>
	.export {
		display: grid;
		gap: 14px;
		padding-top: 24px;
		border-top: 1px solid var(--line);
	}
	.row {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 12px;
	}
	label {
		display: grid;
		gap: 6px;
	}
	select {
		height: 44px;
		padding: 0 10px;
		border: 1px solid var(--line-strong);
		background: var(--bg);
		color: var(--fg);
		font: inherit;
		font-size: 14px;
	}
	.progress {
		display: grid;
		gap: 8px;
		font-size: 13px;
	}
	.bar {
		height: 2px;
		background: var(--line);
	}
	.bar span {
		display: block;
		height: 100%;
		background: var(--accent-fill);
		transition: width 0.2s linear;
	}
	.small {
		font-size: 13px;
	}
	.finish {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding-top: 14px;
		border-top: 1px solid var(--line);
	}
	.ok {
		color: var(--accent);
		font-size: 14px;
	}
	.error {
		color: var(--danger);
		font-size: 14px;
	}
</style>
