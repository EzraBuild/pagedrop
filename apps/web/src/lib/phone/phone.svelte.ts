/**
 * Everything the phone page does: join the session, take and keep pages, and
 * serve them to the PC. Photos can be taken before the PC is reachable; they
 * wait on the phone and go as soon as the direct link is up.
 */
import { PUBLIC_SIGNAL_URL } from '$app/env/public';
import {
	GuestSession,
	Outbox,
	type OutboxPage,
	type Transport,
	isValidSecret,
	randomHex,
	sha256Hex,
	type GuestState
} from '@pagedrop/pairing';
import { testOptions } from '#lib/debug.js';
import { deviceIdFor, deviceLabel } from '#lib/device.js';
import { pairingAvailable } from '#lib/signal.js';
import { missingFeatures } from '#lib/support.js';
import { PhotoError, preparePhoto } from './photo';
import { PhoneStore, type StoredPage } from './store';

export type PhoneView =
	| GuestState
	| { s: 'invalid' }
	| { s: 'unsupported'; missing: string[] }
	/** The site was built without a pairing server. */
	| { s: 'no-pairing' };

export type PageStatus = 'waiting' | 'sending' | 'sent' | 'failed';

export interface PhonePage extends StoredPage {
	/** Object URL of the preview, for the thumbnail. */
	url: string;
	status: PageStatus;
	/** 0-1 while sending. */
	progress: number;
}

const SECRET_KEY = 'pagedrop:secret';

/** Max pages in one session; beyond this the phone asks to export first. */
export const MAX_PAGES = 100;

export class PhoneController {
	view = $state<PhoneView>({ s: 'connecting' });
	pages = $state<PhonePage[]>([]);
	/** Photos being prepared right now. */
	preparing = $state(0);
	error = $state<string | null>(null);
	/** Storage is blocked: pages live only in this tab's memory. */
	ephemeral = $state(false);
	/** The PC asked to shoot this page again. */
	retakeRequest = $state<string | null>(null);
	/** The session ended and its photos were deleted from this phone (or couldn't be). */
	cleared = $state<{ count: number; unsent: number; failed: boolean } | null>(null);

	session: GuestSession | null = null;
	/** Test hook: drop the connection once this many bytes of a full photo went out. */
	debugDropAt: number | null = null;
	debugDrops = 0;
	#store: PhoneStore | null = null;
	#outbox = new Outbox();
	#transport: Transport | null = null;
	#seq = 0;
	/** The session is over and its photos are gone: keep nothing more. */
	#wiped = false;

	constructor() {
		this.#outbox.on('progress', ({ id, part, sent, size }) => {
			const p = this.#find(id);
			if (!p || part !== 'full' || p.status === 'sent') return;
			p.status = 'sending';
			p.progress = size ? sent / size : 1;
			if (this.debugDropAt !== null && sent >= this.debugDropAt && sent < size) {
				this.debugDropAt = null;
				this.debugDrops++;
				this.session?.dropConnection();
			}
		});
		this.#outbox.on('confirmed', ({ id, part }) => {
			const p = this.#find(id);
			if (!p || part !== 'full') return;
			p.status = 'sent';
			p.progress = 1;
			if (!p.delivered) {
				p.delivered = true;
				void this.#persist(this.#stored(p), this.#order());
			}
		});
		this.#outbox.on('mismatch', ({ id }) => {
			const p = this.#find(id);
			if (p) {
				p.status = 'sending';
				p.progress = 0;
			}
		});
		this.#outbox.on('retake', (id) => {
			if (this.#find(id)) this.retakeRequest = id;
		});
		this.#outbox.on('removed', (id) => void this.#removeLocal(id));
		this.#outbox.on('error', () => {
			for (const p of this.pages) if (p.status === 'sending') p.status = 'waiting';
		});
	}

	/** Capture is possible whenever this phone may still belong to the session. */
	get canCapture(): boolean {
		return !['refused', 'ended', 'invalid', 'unsupported', 'error', 'no-pairing'].includes(
			this.view.s
		);
	}

	async init(): Promise<void> {
		const missing = missingFeatures().filter((m) => m !== 'IndexedDB');
		if (missing.length) {
			this.view = { s: 'unsupported', missing };
			return;
		}
		if (!pairingAvailable) {
			this.view = { s: 'no-pairing' };
			return;
		}
		const secret = takeSecret();
		if (!secret) {
			this.view = { s: 'invalid' };
			return;
		}
		this.#store = new PhoneStore(secret);
		try {
			await this.#store.hold();
			const stored = await this.#store.load();
			this.pages = stored.map((p) => this.#toPage(p));
			this.#seq = stored.reduce((m, p) => Math.max(m, p.seq), 0);
			for (const p of stored) this.#outbox.add(outboxPage(p));
			// Photos other sessions left that no PC can ask for any more: delete them.
			void this.#store.sweep().catch(() => {});
		} catch {
			this.ephemeral = true;
		}
		const session = new GuestSession({
			signalUrl: PUBLIC_SIGNAL_URL,
			secret,
			phone: { device: deviceIdFor(secret), label: deviceLabel() },
			...(testOptions() ? { test: testOptions() } : {})
		});
		this.session = session;
		session.on('state', (s) => {
			this.view = s;
			// The PC ended the session, or its room closed: no PC will ask for these photos again.
			if (s.s === 'ended' || (s.s === 'error' && s.reason === 'expired')) void this.#wipe();
		});
		session.on('transport', (transport) => {
			const ch = transport.connect({
				onMessage: (m) => this.#outbox.handle(m),
				onChunk: () => {}
			});
			this.#transport = transport;
			this.#outbox.attach(ch);
			transport.onClose(() => {
				if (this.#transport !== transport) return;
				this.#transport = null;
				this.#outbox.detach();
				for (const p of this.pages) if (p.status === 'sending') p.status = 'waiting';
			});
		});
		exposeDebug(this);
		await session.start();
	}

	/** Adds photos from the camera or the photo library. `replaces` marks a retake. */
	async addFiles(files: ArrayLike<File>, replaces?: string): Promise<void> {
		this.error = null;
		for (const file of Array.from(files)) {
			if (this.#wiped) return;
			if (this.pages.length >= MAX_PAGES && !replaces) {
				this.error = `That's ${MAX_PAGES} pages, the most for one session. Export them on your PC, then start a new session.`;
				return;
			}
			this.preparing++;
			try {
				const photo = await preparePhoto(file);
				const [previewSha, fullSha] = await Promise.all([
					sha256Hex(await photo.preview.arrayBuffer()),
					sha256Hex(await photo.full.arrayBuffer())
				]);
				if (this.#wiped) return;
				const stored: StoredPage = {
					id: randomHex(16),
					seq: ++this.#seq,
					width: photo.width,
					height: photo.height,
					preview: photo.preview,
					full: photo.full,
					previewSha,
					fullSha,
					delivered: false,
					...(replaces ? { replaces } : {})
				};
				// Save first, then show: a page on screen is a page that survives a reload.
				const at = replaces ? this.pages.findIndex((p) => p.id === replaces) : -1;
				const order = this.#order();
				if (at >= 0) order[at] = stored.id;
				else order.push(stored.id);
				await this.#persist(stored, order);
				const page = this.#toPage(stored);
				const old = at >= 0 ? this.pages[at] : undefined;
				if (old) {
					URL.revokeObjectURL(old.url);
					this.pages[at] = page;
					// The PC swaps the page in place when the retake arrives; no "remove" needed.
					this.#outbox.forget(old.id);
					await this.#persistRemove(old.id);
				} else {
					this.pages.push(page);
				}
				this.#outbox.add(outboxPage(stored));
				if (this.retakeRequest === replaces) this.retakeRequest = null;
				replaces = undefined;
			} catch (err) {
				this.error =
					err instanceof PhotoError ? err.message : 'That photo could not be used. Try again.';
			} finally {
				this.preparing--;
			}
		}
	}

	async remove(id: string): Promise<void> {
		const i = this.pages.findIndex((p) => p.id === id);
		const page = i >= 0 ? this.pages[i] : undefined;
		if (!page) return;
		URL.revokeObjectURL(page.url);
		this.pages.splice(i, 1);
		this.#outbox.remove(id);
		if (this.retakeRequest === id) this.retakeRequest = null;
		await this.#persistRemove(id);
	}

	/** The PC deleted this page: drop it here too, without telling the PC again. */
	async #removeLocal(id: string): Promise<void> {
		const i = this.pages.findIndex((p) => p.id === id);
		const page = i >= 0 ? this.pages[i] : undefined;
		if (!page) return;
		URL.revokeObjectURL(page.url);
		this.pages.splice(i, 1);
		if (this.retakeRequest === id) this.retakeRequest = null;
		await this.#persistRemove(id);
	}

	/** Deletes every photo of this session from the phone: the screen, the outbox and storage. */
	async #wipe(): Promise<void> {
		if (this.#wiped) return;
		this.#wiped = true;
		const count = this.pages.length;
		const unsent = this.pages.filter((p) => !p.delivered).length;
		for (const p of this.pages) {
			URL.revokeObjectURL(p.url);
			this.#outbox.forget(p.id);
		}
		this.pages = [];
		this.retakeRequest = null;
		let failed = false;
		try {
			await this.#store?.wipe();
		} catch {
			// Storage that was blocked all along holds nothing; storage that fails now might.
			failed = !this.ephemeral;
		}
		if (count || failed) this.cleared = { count, unsent, failed };
	}

	destroy(): void {
		this.session?.close();
		for (const p of this.pages) URL.revokeObjectURL(p.url);
	}

	#find(id: string): PhonePage | undefined {
		return this.pages.find((p) => p.id === id);
	}

	#toPage(p: StoredPage): PhonePage {
		return {
			...p,
			url: URL.createObjectURL(p.preview),
			status: p.delivered ? 'sent' : 'waiting',
			progress: p.delivered ? 1 : 0
		};
	}

	#stored(p: PhonePage): StoredPage {
		const { url: _u, status: _s, progress: _p, ...rest } = p;
		return { ...rest };
	}

	#order(): string[] {
		return this.pages.map((p) => p.id);
	}

	async #persist(page: StoredPage, order: string[]): Promise<void> {
		if (this.ephemeral || this.#wiped || !this.#store) return;
		try {
			await this.#store.put(page, order);
		} catch {
			this.ephemeral = true;
		}
	}

	async #persistRemove(id: string): Promise<void> {
		if (this.ephemeral || this.#wiped || !this.#store) return;
		try {
			await this.#store.remove(id, this.#order());
		} catch {
			this.ephemeral = true;
		}
	}
}

function outboxPage(p: StoredPage): OutboxPage {
	return {
		meta: {
			id: p.id,
			seq: p.seq,
			width: p.width,
			height: p.height,
			preview: { size: p.preview.size, sha256: p.previewSha, mime: 'image/jpeg' },
			full: { size: p.full.size, sha256: p.fullSha, mime: p.full.type || 'image/jpeg' },
			...(p.replaces ? { replaces: p.replaces } : {})
		},
		preview: p.preview,
		full: p.full
	};
}

/**
 * Test hook, only when localStorage has pagedrop:debug = 1: lets browser
 * tests cut the direct link to prove transfers resume.
 */
function exposeDebug(phone: PhoneController): void {
	try {
		if (localStorage.getItem('pagedrop:debug') !== '1') return;
	} catch {
		return;
	}
	(window as unknown as { __pagedrop: unknown }).__pagedrop = {
		dropLink: () => phone.session?.dropConnection(),
		dropSignal: () => phone.session?.dropSignal(),
		dropAfter: (bytes: number) => (phone.debugDropAt = bytes),
		drops: () => phone.debugDrops
	};
}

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
