/**
 * The PC's pages: received from the phone through the Inbox, straightened in
 * a worker, kept in IndexedDB so a refresh keeps them. Pages outlive pairing
 * sessions; a new code doesn't throw away the document being scanned.
 */
import { Inbox, type InboxPage, type PageMeta, type Transport } from '@pagedrop/pairing';
import {
	type EnhanceMode,
	type PageShape,
	type Quad,
	type Rotation,
	fullQuad,
	nextRotation
} from '@pagedrop/scan';
import { type StoredBlob, fromStored, kv, toStored } from '#lib/kv.js';
import { Scanner } from './scanner';

/** Below this detection score the page asks the user to check its corners. */
export const CHECK_BELOW = 0.45;

export type ProcessState = 'waiting' | 'working' | 'done' | 'failed';

export interface PcPage {
	id: string;
	seq: number;
	width: number;
	height: number;
	/** Object URL of the phone's preview once it arrived. */
	previewUrl: string | null;
	full: Blob | null;
	/** Bytes of the full photo received so far. */
	received: number;
	size: number;
	/** When the phone announced it and when the preview arrived (ms, performance clock). */
	announcedAt: number;
	shownAt: number | null;

	/** The decoded photo's size (EXIF orientation applied); corners are in these pixels. */
	photoW: number | null;
	photoH: number | null;
	/** What the detector found, and what is used (the user may have moved them). */
	detected: Quad | null;
	corners: Quad | null;
	/** The detector found a page (false: the whole photo is used). */
	found: boolean;
	score: number;
	state: ProcessState;
	error: string | null;
	/** The scan look: colour, grayscale, black and white, or the plain photo. */
	mode: EnhanceMode;
	/** Quarter turns clockwise applied after straightening. */
	rotation: Rotation;
	/** The phone was asked to shoot this page again. */
	retakeAsked: boolean;
	/** The straightened page, full size, and a small copy for the grid. */
	processed: Blob | null;
	thumbUrl: string | null;
	outW: number;
	outH: number;
	shape: PageShape | null;
	processMs: number | null;
}

interface ScanData {
	photoW: number;
	photoH: number;
	detected: Quad | null;
	corners: Quad;
	found: boolean;
	score: number;
	processed?: StoredBlob;
	thumb?: StoredBlob;
	outW: number;
	outH: number;
	shape: PageShape;
	mode?: EnhanceMode;
	rotation?: Rotation;
}

/** Photos are stored as ArrayBuffers: Safari's Private Browsing refuses Blobs in IndexedDB. */
interface Stored {
	meta: PageMeta;
	preview?: StoredBlob;
	full?: StoredBlob;
	scan?: ScanData;
}

const INDEX = 'pc:pages';
const LOOK = 'pc:look';
const DROPPED = 'pc:dropped';
/** Pages deleted but still in their undo window. Leaving the page ends the window. */
const PENDING = 'pc:pending-delete';
/** How long a deleted page can be brought back. */
export const UNDO_MS = 6000;
const MODES: EnhanceMode[] = ['color', 'gray', 'bw', 'original'];
const pageKey = (id: string) => `pc:page:${id}`;

export class PagesController {
	pages = $state<PcPage[]>([]);
	/** A part failed its checksum and is being fetched again. */
	repairs = $state(0);
	ephemeral = $state(false);
	/** The look new pages get, and what "apply to all" set last. */
	look = $state<EnhanceMode>('color');
	/** Text for a polite live region (e.g. "Page 3 moved to position 1"). */
	announcement = $state('');
	/** What was just deleted (one page, or all of them) and can still be brought back. */
	undoable = $state<{ label: string } | null>(null);

	readonly inbox = new Inbox();
	#pendingDelete: {
		items: { page: PcPage; index: number }[];
		timer: ReturnType<typeof setTimeout>;
	} | null = null;
	#scanner = new Scanner();
	#transport: Transport | null = null;
	#queue: string[] = [];
	#running = false;

	constructor() {
		this.inbox.on('announced', (meta) => this.#onAnnounced(meta));
		this.inbox.on('progress', ({ id, part, received }) => {
			if (part !== 'full') return;
			const p = this.#find(id);
			if (p) p.received = received;
		});
		this.inbox.on('received', ({ id, part, blob }) => {
			const p = this.#find(id);
			if (!p) return;
			if (part === 'preview') {
				p.previewUrl = URL.createObjectURL(blob);
				p.shownAt ??= performance.now();
			} else {
				p.full = blob;
				p.received = p.size;
				this.#enqueue(id);
			}
			void this.#persist(id);
		});
		this.inbox.on('removed', (id) => void this.#drop(id));
		this.inbox.on('corrupt', () => this.repairs++);
	}

	/** Loads pages kept from earlier (before a refresh). */
	async restore(): Promise<void> {
		try {
			const look = await kv.get<EnhanceMode>(LOOK);
			if (look && MODES.includes(look)) this.look = look;
			for (const id of (await kv.get<string[]>(DROPPED)) ?? []) this.inbox.dropped.add(id);
			let ids = (await kv.get<string[]>(INDEX)) ?? [];
			// Deletes still in their undo window when the page was left are final now.
			const pending = (await kv.get<string[]>(PENDING)) ?? [];
			if (pending.length) {
				for (const id of pending) this.inbox.dropped.add(id);
				ids = ids.filter((id) => !pending.includes(id));
				await kv.batch([
					...pending.map((id) => ({ del: pageKey(id) })),
					{ set: DROPPED, value: [...this.inbox.dropped] },
					{ set: INDEX, value: ids },
					{ del: PENDING }
				]);
			}
			const stored = (await Promise.all(ids.map((id) => kv.get<Stored>(pageKey(id))))).filter(
				(s): s is Stored => !!s
			);
			const restored = stored.map((s) => ({
				s,
				preview: s.preview ? fromStored(s.preview) : undefined,
				full: s.full ? fromStored(s.full) : undefined
			}));
			this.inbox.restore(
				restored.map(({ s, preview, full }): InboxPage => {
					const page: InboxPage = { meta: s.meta };
					if (preview) page.preview = preview;
					if (full) page.full = full;
					return page;
				})
			);
			this.pages = restored.map(({ s, preview, full }) => {
				const page: PcPage = {
					...this.#fromMeta(s.meta),
					previewUrl: preview ? URL.createObjectURL(preview) : null,
					full: full ?? null,
					received: full ? s.meta.full.size : 0,
					shownAt: preview ? 0 : null
				};
				const scan = s.scan;
				if (scan) {
					Object.assign(page, {
						photoW: scan.photoW,
						photoH: scan.photoH,
						detected: scan.detected,
						corners: scan.corners,
						found: scan.found,
						score: scan.score,
						outW: scan.outW,
						outH: scan.outH,
						shape: scan.shape,
						mode: scan.mode ?? this.look,
						rotation: scan.rotation ?? 0
					});
					// Results saved before scan looks existed (no mode) are made again.
					if (scan.processed && scan.thumb && scan.mode) {
						page.processed = fromStored(scan.processed);
						page.thumbUrl = URL.createObjectURL(fromStored(scan.thumb));
						page.state = 'done';
					}
				}
				return page;
			});
			for (const p of this.pages) if (p.full && p.state !== 'done') this.#enqueue(p.id);
		} catch {
			this.ephemeral = true;
		}
	}

	/** Connect the inbox to a freshly opened direct link. */
	/** Receive pages over this transport (the direct link or the relay). */
	attach(transport: Transport): void {
		const channel = transport.connect({
			onMessage: (m) => this.inbox.handle(m),
			onChunk: (b) => this.inbox.handleChunk(b)
		});
		this.#transport = transport;
		this.inbox.attach(channel);
		transport.onClose(() => {
			if (this.#transport !== transport) return;
			this.#transport = null;
			this.inbox.detach();
		});
	}

	/** Use these corners (photo pixels) and straighten again. */
	setCorners(id: string, quad: Quad): void {
		const p = this.#find(id);
		if (!p) return;
		p.corners = quad;
		this.#enqueue(id);
	}

	/** Use this look for every page (and for new ones). */
	setLook(mode: EnhanceMode): void {
		this.look = mode;
		void kv.set(LOOK, mode).catch(() => (this.ephemeral = true));
		for (const p of this.pages) {
			if (p.mode === mode) continue;
			p.mode = mode;
			if (p.full) this.#enqueue(p.id);
		}
	}

	/** Use this look for one page. */
	setMode(id: string, mode: EnhanceMode): void {
		const p = this.#find(id);
		if (!p || p.mode === mode) return;
		p.mode = mode;
		if (p.full) this.#enqueue(id);
	}

	/** Try a failed page again. */
	retry(id: string): void {
		this.#enqueue(id);
	}

	/** Ask the phone to shoot this page again. Its replacement takes the same place. */
	retake(id: string): void {
		const p = this.#find(id);
		if (!p) return;
		p.retakeAsked = true;
		this.inbox.retake(id);
	}

	/** Move a page to a new position (0-based) in the document. */
	move(id: string, to: number): void {
		const from = this.pages.findIndex((p) => p.id === id);
		if (from < 0) return;
		const target = Math.max(0, Math.min(this.pages.length - 1, to));
		if (target === from) return;
		const [page] = this.pages.splice(from, 1);
		this.pages.splice(target, 0, page!);
		this.announcement = `Page ${from + 1} moved to position ${target + 1}`;
		void this.#saveIndex();
	}

	/** A quarter turn clockwise. */
	rotatePage(id: string): void {
		const p = this.#find(id);
		if (!p) return;
		p.rotation = nextRotation(p.rotation);
		if (p.full) this.#enqueue(id);
	}

	/** Takes a page out of the document. It can be brought back with undo for a few seconds. */
	deletePage(id: string): void {
		const index = this.pages.findIndex((p) => p.id === id);
		if (index < 0) return;
		this.#commitDelete();
		const [page] = this.pages.splice(index, 1);
		this.#queue = this.#queue.filter((q) => q !== id);
		this.#holdForUndo([{ page: page!, index }], `Page ${index + 1} deleted`);
	}

	/**
	 * Takes every page out, to start the next document clean. Undo brings them
	 * back for a few seconds; after that they are deleted here and on the phone.
	 */
	clearAll(): void {
		this.#commitDelete();
		const count = this.pages.length;
		if (!count) return;
		const items = this.pages.map((page, index) => ({ page, index }));
		this.pages = [];
		this.#queue = [];
		this.#holdForUndo(items, count === 1 ? 'Page cleared' : `All ${count} pages cleared`);
	}

	#holdForUndo(items: { page: PcPage; index: number }[], label: string): void {
		this.undoable = { label };
		this.announcement = label;
		this.#pendingDelete = { items, timer: setTimeout(() => this.#commitDelete(), UNDO_MS) };
		// Saved now, so a refresh or a closed tab can't bring the pages back.
		kv.set(
			PENDING,
			items.map(({ page }) => page.id)
		).catch(() => (this.ephemeral = true));
	}

	undoDelete(): void {
		const pending = this.#pendingDelete;
		if (!pending) return;
		clearTimeout(pending.timer);
		this.#pendingDelete = null;
		this.undoable = null;
		kv.del(PENDING).catch(() => (this.ephemeral = true));
		for (const { page, index } of pending.items) {
			// Parts that finished arriving during the undo window.
			const got = this.inbox.pages.get(page.id);
			if (got?.preview && !page.previewUrl) page.previewUrl = URL.createObjectURL(got.preview);
			if (got?.full && !page.full) {
				page.full = got.full;
				page.received = page.size;
			}
			this.pages.splice(Math.min(index, this.pages.length), 0, page);
			if (page.full && page.state !== 'done') this.#enqueue(page.id);
		}
		const [first] = pending.items;
		this.announcement =
			pending.items.length === 1 && first
				? `Page ${first.index + 1} restored`
				: `${pending.items.length} pages restored`;
	}

	/** Make a pending delete final: forget the pages here and tell the phone. */
	#commitDelete(): void {
		const pending = this.#pendingDelete;
		if (!pending) return;
		clearTimeout(pending.timer);
		this.#pendingDelete = null;
		this.undoable = null;
		for (const { page } of pending.items) {
			this.#revoke(page);
			this.inbox.drop(page.id);
		}
		kv.batch([
			...pending.items.map(({ page }) => ({ del: pageKey(page.id) })),
			{ set: DROPPED, value: [...this.inbox.dropped] },
			{ set: INDEX, value: this.pages.map((p) => p.id) },
			{ del: PENDING }
		]).catch(() => (this.ephemeral = true));
	}

	async #saveIndex(): Promise<void> {
		try {
			await kv.set(
				INDEX,
				this.pages.map((p) => p.id)
			);
		} catch {
			this.ephemeral = true;
		}
	}

	destroy(): void {
		this.#commitDelete();
		for (const p of this.pages) {
			if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
			if (p.thumbUrl) URL.revokeObjectURL(p.thumbUrl);
		}
		this.inbox.detach();
		this.#scanner.destroy();
	}

	#find(id: string): PcPage | undefined {
		return this.pages.find((p) => p.id === id);
	}

	#fromMeta(meta: PageMeta): PcPage {
		return {
			id: meta.id,
			seq: meta.seq,
			width: meta.width,
			height: meta.height,
			previewUrl: null,
			full: null,
			received: 0,
			size: meta.full.size,
			announcedAt: performance.now(),
			shownAt: null,
			photoW: null,
			photoH: null,
			detected: null,
			corners: null,
			found: false,
			score: 0,
			state: 'waiting',
			error: null,
			mode: this.look,
			rotation: 0,
			retakeAsked: false,
			processed: null,
			thumbUrl: null,
			outW: 0,
			outH: 0,
			shape: null,
			processMs: null
		};
	}

	#onAnnounced(meta: PageMeta): void {
		if (this.#find(meta.id)) return;
		const page = this.#fromMeta(meta);
		// A retake takes the place of the page it replaces.
		const at = meta.replaces ? this.pages.findIndex((p) => p.id === meta.replaces) : -1;
		if (at >= 0) {
			const old = this.pages[at]!;
			this.#revoke(old);
			this.pages[at] = page;
			this.inbox.forget(old.id);
			void kv.del(pageKey(old.id)).catch(() => {});
		} else {
			this.pages.push(page);
		}
		void this.#persist(meta.id);
	}

	#enqueue(id: string): void {
		if (!this.#queue.includes(id)) this.#queue.push(id);
		const p = this.#find(id);
		if (p && p.state !== 'working') p.state = 'waiting';
		void this.#run();
	}

	async #run(): Promise<void> {
		if (this.#running) return;
		this.#running = true;
		try {
			while (this.#queue.length) {
				const id = this.#queue.shift()!;
				await this.#process(id);
			}
		} finally {
			this.#running = false;
		}
	}

	async #process(id: string): Promise<void> {
		const p = this.#find(id);
		if (!p?.full) return;
		p.state = 'working';
		p.error = null;
		const t0 = performance.now();
		try {
			if (!p.corners || p.photoW === null) {
				const d = await this.#scanner.detect(id, p.full);
				p.photoW = d.width;
				p.photoH = d.height;
				p.detected = d.quad;
				p.found = !!d.quad;
				p.score = d.score;
				p.corners ??= d.quad ?? fullQuad(d.width, d.height);
			}
			// Reactive state is a proxy, which can't be posted to a worker: send a plain copy.
			const r = await this.#scanner.process(
				id,
				p.full,
				$state.snapshot(p.corners),
				p.mode,
				p.rotation
			);
			if (!this.#find(id)) return;
			if (p.thumbUrl) URL.revokeObjectURL(p.thumbUrl);
			p.processed = r.page;
			p.thumbUrl = URL.createObjectURL(r.thumb);
			p.outW = r.width;
			p.outH = r.height;
			p.shape = r.shape;
			p.processMs = performance.now() - t0;
			p.state = 'done';
			await this.#persist(id, r.thumb);
		} catch (err) {
			p.state = 'failed';
			p.error = err instanceof Error ? err.message : String(err);
		}
	}

	#revoke(p: PcPage): void {
		if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
		if (p.thumbUrl) URL.revokeObjectURL(p.thumbUrl);
	}

	async #drop(id: string): Promise<void> {
		const i = this.pages.findIndex((p) => p.id === id);
		if (i < 0) return;
		this.#revoke(this.pages[i]!);
		this.pages.splice(i, 1);
		this.#queue = this.#queue.filter((q) => q !== id);
		try {
			await kv.del(pageKey(id));
			await kv.set(
				INDEX,
				this.pages.map((x) => x.id)
			);
		} catch {
			this.ephemeral = true;
		}
	}

	async #persist(id: string, thumb?: Blob): Promise<void> {
		if (this.ephemeral) return;
		const page = this.inbox.pages.get(id);
		const p = this.#find(id);
		if (!page || !p) return;
		try {
			const prev = await kv.get<Stored>(pageKey(id));
			const stored: Stored = { meta: page.meta };
			if (page.preview) stored.preview = prev?.preview ?? (await toStored(page.preview));
			if (page.full) stored.full = prev?.full ?? (await toStored(page.full));
			if (p.corners && p.photoW !== null && p.photoH !== null && p.shape) {
				// Plain copies: reactive proxies can't be stored in IndexedDB.
				const scan: ScanData = {
					photoW: p.photoW,
					photoH: p.photoH,
					detected: $state.snapshot(p.detected),
					corners: $state.snapshot(p.corners),
					found: p.found,
					score: p.score,
					outW: p.outW,
					outH: p.outH,
					shape: p.shape,
					mode: p.mode,
					rotation: p.rotation
				};
				if (p.processed) scan.processed = await toStored(p.processed);
				if (thumb) scan.thumb = await toStored(thumb);
				else if (prev?.scan?.thumb) scan.thumb = prev.scan.thumb;
				stored.scan = scan;
			}
			await kv.set(pageKey(id), stored);
			await kv.set(
				INDEX,
				this.pages.map((x) => x.id)
			);
		} catch {
			this.ephemeral = true;
		}
	}
}
