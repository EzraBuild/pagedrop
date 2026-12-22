/**
 * Everything the phone page does: join the session, take and keep pages.
 * Photos can be taken before the PC is reachable; they wait on the phone.
 */
import { PUBLIC_SIGNAL_URL } from '$app/env/public';
import { GuestSession, isValidSecret, randomHex, type GuestState } from '@pagedrop/pairing';
import { deviceIdFor, deviceLabel } from '#lib/device.js';
import { missingFeatures } from '#lib/support.js';
import { PhotoError, preparePhoto } from './photo';
import { PhoneStore, type StoredPage } from './store';

export type PhoneView = GuestState | { s: 'invalid' } | { s: 'unsupported'; missing: string[] };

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

	session: GuestSession | null = null;
	#store: PhoneStore | null = null;
	#seq = 0;

	/** Capture is possible whenever this phone may still belong to the session. */
	get canCapture(): boolean {
		return !['refused', 'ended', 'invalid', 'unsupported', 'error'].includes(this.view.s);
	}

	async init(): Promise<void> {
		const missing = missingFeatures().filter((m) => m !== 'IndexedDB');
		if (missing.length) {
			this.view = { s: 'unsupported', missing };
			return;
		}
		const secret = takeSecret();
		if (!secret) {
			this.view = { s: 'invalid' };
			return;
		}
		this.#store = new PhoneStore(secret);
		try {
			const stored = await this.#store.load();
			this.pages = stored.map((p) => this.#toPage(p));
			this.#seq = stored.reduce((m, p) => Math.max(m, p.seq), 0);
		} catch {
			this.ephemeral = true;
		}
		const session = new GuestSession({
			signalUrl: PUBLIC_SIGNAL_URL,
			secret,
			phone: { device: deviceIdFor(secret), label: deviceLabel() }
		});
		this.session = session;
		session.on('state', (s) => (this.view = s));
		await session.start();
	}

	/** Adds photos from the camera or the photo library. `replaces` marks a retake. */
	async addFiles(files: ArrayLike<File>, replaces?: string): Promise<void> {
		this.error = null;
		for (const file of Array.from(files)) {
			if (this.pages.length >= MAX_PAGES && !replaces) {
				this.error = `That's ${MAX_PAGES} pages, the most for one session. Export them on your PC, then start a new session.`;
				return;
			}
			this.preparing++;
			try {
				const photo = await preparePhoto(file);
				const stored: StoredPage = {
					id: randomHex(16),
					seq: ++this.#seq,
					width: photo.width,
					height: photo.height,
					preview: photo.preview,
					full: photo.full,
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
					await this.#persistRemove(old.id);
				} else {
					this.pages.push(page);
				}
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
		await this.#persistRemove(id);
	}

	destroy(): void {
		this.session?.close();
		for (const p of this.pages) URL.revokeObjectURL(p.url);
	}

	#toPage(p: StoredPage): PhonePage {
		return {
			...p,
			url: URL.createObjectURL(p.preview),
			status: p.delivered ? 'sent' : 'waiting',
			progress: p.delivered ? 1 : 0
		};
	}

	#order(): string[] {
		return this.pages.map((p) => p.id);
	}

	async #persist(page: StoredPage, order: string[]): Promise<void> {
		if (this.ephemeral || !this.#store) return;
		try {
			await this.#store.put(page, order);
		} catch {
			this.ephemeral = true;
		}
	}

	async #persistRemove(id: string): Promise<void> {
		if (this.ephemeral || !this.#store) return;
		try {
			await this.#store.remove(id, this.#order());
		} catch {
			this.ephemeral = true;
		}
	}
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
