/**
 * The phone's pages, kept in IndexedDB until the PC confirms it has them, so a
 * reload, a locked screen or a dropped connection never loses a photo.
 * Keys are scoped to the session: `phone:<sid>:index` and `phone:<sid>:<id>`.
 * Photos are stored as ArrayBuffers (see toStored) so Private Browsing works.
 */
import { type StoredBlob, fromStored, kv, toStored } from '#lib/kv.js';

export interface StoredPage {
	id: string;
	seq: number;
	width: number;
	height: number;
	preview: Blob;
	full: Blob;
	previewSha: string;
	fullSha: string;
	/** Set when this page replaces an earlier one (retake). */
	replaces?: string;
	/** The PC has confirmed the full photo. */
	delivered: boolean;
}

type Record = Omit<StoredPage, 'preview' | 'full'> & { preview: StoredBlob; full: StoredBlob };

export class PhoneStore {
	#sid: string;

	constructor(secret: string) {
		this.#sid = secret.slice(0, 8);
	}

	#k(id: string) {
		return `phone:${this.#sid}:${id}`;
	}

	async load(): Promise<StoredPage[]> {
		const ids = (await kv.get<string[]>(this.#k('index'))) ?? [];
		const records = await Promise.all(ids.map((id) => kv.get<Record>(this.#k(id))));
		return records
			.filter((r): r is Record => !!r)
			.map((r) => ({ ...r, preview: fromStored(r.preview), full: fromStored(r.full) }))
			.sort((a, b) => a.seq - b.seq);
	}

	async put(page: StoredPage, order: string[]): Promise<void> {
		const record: Record = {
			...page,
			preview: await toStored(page.preview),
			full: await toStored(page.full)
		};
		await kv.set(this.#k(page.id), record);
		await kv.set(this.#k('index'), order);
	}

	async remove(id: string, order: string[]): Promise<void> {
		await kv.del(this.#k(id));
		await kv.set(this.#k('index'), order);
	}

	async clear(ids: string[]): Promise<void> {
		await Promise.all(ids.map((id) => kv.del(this.#k(id))));
		await kv.del(this.#k('index'));
	}
}
