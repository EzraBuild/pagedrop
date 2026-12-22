/**
 * The PC's pages: received from the phone through the Inbox, kept in
 * IndexedDB so a refresh keeps them. Pages outlive pairing sessions; a new
 * code doesn't throw away the document being scanned.
 */
import {
	type Channel,
	Inbox,
	type InboxPage,
	type PageMeta,
	type PeerLink,
	dataChannel
} from '@pagedrop/pairing';
import { type StoredBlob, fromStored, kv, toStored } from '#lib/kv.js';

export interface PcPage {
	id: string;
	seq: number;
	width: number;
	height: number;
	/** Object URL of the preview once it arrived. */
	previewUrl: string | null;
	full: Blob | null;
	/** Bytes of the full photo received so far. */
	received: number;
	size: number;
	/** When the phone announced it and when the preview arrived (ms, performance clock). */
	announcedAt: number;
	shownAt: number | null;
}

/** Photos are stored as ArrayBuffers: Safari's Private Browsing refuses Blobs in IndexedDB. */
interface Stored {
	meta: PageMeta;
	preview?: StoredBlob;
	full?: StoredBlob;
}

const INDEX = 'pc:pages';
const pageKey = (id: string) => `pc:page:${id}`;

export class PagesController {
	pages = $state<PcPage[]>([]);
	/** A part failed its checksum and is being fetched again. */
	repairs = $state(0);
	ephemeral = $state(false);

	readonly inbox = new Inbox();
	#channel: (Channel & { detach: () => void }) | null = null;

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
			}
			void this.#persist(id);
		});
		this.inbox.on('removed', (id) => void this.#drop(id));
		this.inbox.on('corrupt', () => this.repairs++);
	}

	/** Loads pages kept from earlier (before a refresh). */
	async restore(): Promise<void> {
		try {
			const ids = (await kv.get<string[]>(INDEX)) ?? [];
			const stored = (await Promise.all(ids.map((id) => kv.get<Stored>(pageKey(id)))))
				.filter((s): s is Stored => !!s)
				.map((s) => ({
					meta: s.meta,
					preview: s.preview ? fromStored(s.preview) : undefined,
					full: s.full ? fromStored(s.full) : undefined
				}));
			this.inbox.restore(
				stored.map((s): InboxPage => {
					const page: InboxPage = { meta: s.meta };
					if (s.preview) page.preview = s.preview;
					if (s.full) page.full = s.full;
					return page;
				})
			);
			this.pages = stored.map((s) => ({
				...this.#fromMeta(s.meta),
				previewUrl: s.preview ? URL.createObjectURL(s.preview) : null,
				full: s.full ?? null,
				received: s.full ? s.meta.full.size : 0,
				shownAt: s.preview ? 0 : null
			}));
		} catch {
			this.ephemeral = true;
		}
	}

	/** Connect the inbox to a freshly opened direct link. */
	attach(link: PeerLink, ch: RTCDataChannel): void {
		this.#channel?.detach();
		const channel = dataChannel(ch, link.maxMessageSize, {
			onMessage: (m) => this.inbox.handle(m),
			onChunk: (b) => this.inbox.handleChunk(b)
		});
		this.#channel = channel;
		this.inbox.attach(channel);
		ch.addEventListener('close', () => {
			if (this.#channel === channel) {
				channel.detach();
				this.inbox.detach();
				this.#channel = null;
			}
		});
	}

	/** Ask the phone to shoot this page again. */
	retake(id: string): void {
		this.inbox.retake(id);
	}

	destroy(): void {
		for (const p of this.pages) if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
		this.#channel?.detach();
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
			shownAt: null
		};
	}

	#onAnnounced(meta: PageMeta): void {
		if (this.#find(meta.id)) return;
		const page = this.#fromMeta(meta);
		// A retake takes the place of the page it replaces.
		const at = meta.replaces ? this.pages.findIndex((p) => p.id === meta.replaces) : -1;
		if (at >= 0) {
			const old = this.pages[at]!;
			if (old.previewUrl) URL.revokeObjectURL(old.previewUrl);
			this.pages[at] = page;
			this.inbox.forget(old.id);
			void kv.del(pageKey(old.id)).catch(() => {});
		} else {
			this.pages.push(page);
		}
		void this.#persist(meta.id);
	}

	async #drop(id: string): Promise<void> {
		const i = this.pages.findIndex((p) => p.id === id);
		if (i < 0) return;
		const p = this.pages[i]!;
		if (p.previewUrl) URL.revokeObjectURL(p.previewUrl);
		this.pages.splice(i, 1);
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

	async #persist(id: string): Promise<void> {
		if (this.ephemeral) return;
		const page = this.inbox.pages.get(id);
		if (!page) return;
		try {
			const stored: Stored = { meta: page.meta };
			if (page.preview) stored.preview = await toStored(page.preview);
			if (page.full) stored.full = await toStored(page.full);
			await kv.set(pageKey(id), stored);
			await kv.set(
				INDEX,
				this.pages.map((p) => p.id)
			);
		} catch {
			this.ephemeral = true;
		}
	}
}
