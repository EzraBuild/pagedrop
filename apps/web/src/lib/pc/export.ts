/**
 * Export: a PDF with an invisible, searchable text layer, or single pages as
 * images. OCR runs in tesseract.js's own Web Worker, from files this app
 * serves itself (static/vendor/tesseract), so nothing goes to a CDN.
 *
 * Each PDF page is the straightened JPEG, with Tesseract's text-only page
 * drawn over it in the same rectangle. Tesseract writes that text with a
 * glyph-less font mapped to Unicode, so search and copy work for Amharic as
 * well as English without embedding an Ethiopic font.
 */
import type { PageShape } from '@pagedrop/scan';
import type { PcPage } from './pages.svelte';

export type PageSize = 'auto' | 'a4' | 'letter';
export type OcrLang = 'off' | 'eng' | 'amh' | 'eng+amh';

/** Page sizes in PDF points (1/72 inch), portrait. */
export const PAPER = { a4: { w: 595.28, h: 841.89 }, letter: { w: 612, h: 792 } } as const;

const OCR_BASE = '/vendor/tesseract';

export interface ExportProgress {
	stage: 'loading' | 'reading' | 'writing';
	/** Pages finished so far, with a fraction for the current one. */
	done: number;
	total: number;
}

/**
 * The PDF page for an image of outW x outH: A4 or Letter in the image's
 * orientation. "auto" picks Letter only for Letter-shaped pages; other shapes
 * (receipts) keep their own proportions at A4 width.
 */
export function pageBox(
	size: PageSize,
	shape: PageShape | null,
	outW: number,
	outH: number
): { w: number; h: number } {
	const landscape = outW > outH;
	const paper =
		size === 'letter' || (size === 'auto' && shape === 'letter') ? PAPER.letter : PAPER.a4;
	if (size === 'auto' && shape !== 'a4' && shape !== 'letter') {
		const w = landscape ? paper.h : paper.w;
		return { w, h: (w * outH) / outW };
	}
	return landscape ? { w: paper.h, h: paper.w } : { w: paper.w, h: paper.h };
}

/** Where to draw an image of outW x outH inside a page box, keeping its shape and centring it. */
export function fit(box: { w: number; h: number }, outW: number, outH: number) {
	const s = Math.min(box.w / outW, box.h / outH);
	const width = outW * s;
	const height = outH * s;
	return { x: (box.w - width) / 2, y: (box.h - height) / 2, width, height };
}

export async function buildPdf(
	pages: PcPage[],
	opts: {
		size: PageSize;
		ocr: OcrLang;
		title?: string;
		onProgress?: (p: ExportProgress) => void;
		signal?: AbortSignal;
	}
): Promise<Blob> {
	const ready = pages.filter((p) => p.processed);
	if (!ready.length) throw new Error('There are no finished pages to export yet.');
	const total = ready.length;
	const { PDFDocument } = await import('pdf-lib');
	const pdf = await PDFDocument.create();
	pdf.setTitle(opts.title ?? 'Scan');
	pdf.setCreator('Pagedrop');
	pdf.setProducer('Pagedrop');

	let worker: import('tesseract.js').Worker | null = null;
	let current = 0;
	try {
		if (opts.ocr !== 'off') {
			opts.onProgress?.({ stage: 'loading', done: 0, total });
			const { createWorker } = await import('tesseract.js');
			worker = await createWorker(opts.ocr.split('+'), 1, {
				workerPath: `${OCR_BASE}/worker.min.js`,
				corePath: `${OCR_BASE}/core`,
				langPath: `${OCR_BASE}/lang`,
				logger: (m) => {
					if (m.status === 'recognizing text') {
						opts.onProgress?.({ stage: 'reading', done: current + m.progress, total });
					}
				}
			});
			// Pages are roughly 300 dpi; tells Tesseract the text size and the layer's page size.
			await worker.setParameters({ user_defined_dpi: '300' });
		}
		for (const [i, page] of ready.entries()) {
			if (opts.signal?.aborted) throw new DOMException('Export cancelled', 'AbortError');
			current = i;
			const image = await pdf.embedJpg(await page.processed!.arrayBuffer());
			const box = pageBox(opts.size, page.shape, page.outW, page.outH);
			const rect = fit(box, page.outW, page.outH);
			const pdfPage = pdf.addPage([box.w, box.h]);
			pdfPage.drawImage(image, rect);
			if (worker) {
				const { data } = await worker.recognize(
					page.processed!,
					{ pdfTextOnly: true, pdfTitle: opts.title ?? 'Scan' },
					{ pdf: true, text: false }
				);
				if (data.pdf) {
					const [layer] = await pdf.embedPdf(new Uint8Array(data.pdf));
					if (layer) pdfPage.drawPage(layer, rect);
				}
			}
			opts.onProgress?.({ stage: worker ? 'reading' : 'writing', done: i + 1, total });
		}
		opts.onProgress?.({ stage: 'writing', done: total, total });
		const bytes = await pdf.save();
		return new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
	} finally {
		await worker?.terminate();
	}
}

/** One page as JPG (as processed) or PNG (re-encoded losslessly from it). */
export async function pageImage(page: PcPage, type: 'jpg' | 'png'): Promise<Blob> {
	if (!page.processed) throw new Error('This page is not ready yet.');
	if (type === 'jpg') return page.processed;
	const bmp = await createImageBitmap(page.processed);
	const canvas = new OffscreenCanvas(bmp.width, bmp.height);
	canvas.getContext('2d')!.drawImage(bmp, 0, 0);
	bmp.close();
	return canvas.convertToBlob({ type: 'image/png' });
}

/** Copies a page to the clipboard as PNG (the format browsers accept for images). */
export async function copyPage(page: PcPage): Promise<void> {
	if (typeof ClipboardItem === 'undefined' || !navigator.clipboard?.write) {
		throw new Error("This browser can't copy images. Download the page instead.");
	}
	const png = pageImage(page, 'png');
	// Safari wants the promise passed straight into ClipboardItem, inside the click.
	await navigator.clipboard.write([new ClipboardItem({ 'image/png': png })]);
}

export function download(blob: Blob, filename: string): void {
	const url = URL.createObjectURL(blob);
	const a = document.createElement('a');
	a.href = url;
	a.download = filename;
	document.body.append(a);
	a.click();
	a.remove();
	setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export function fileStem(date = new Date()): string {
	const d = date.toISOString().slice(0, 10);
	return `pagedrop-${d}`;
}
