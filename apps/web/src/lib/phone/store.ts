/**
 * The phone's pages, kept in IndexedDB until the PC confirms it has them, so a
 * reload, a locked screen or a dropped connection never loses a photo.
 * Keys are scoped to the session: `phone:<sid>:index` and `phone:<sid>:<id>`.
 */
import { kv } from '#lib/kv.js';

export interface StoredPage {
	id: string;
	seq: number;
	width: number;
	height: number;
	preview: Blob;
	full: Blob;
	/** Set when this page replaces an earlier one (retake). */
	replaces?: string;
	/** The PC has confirmed the full photo. */
	delivered: boolean;
}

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
		const pages = await Promise.all(ids.map((id) => kv.get<StoredPage>(this.#k(id))));
		return pages.filter((p): p is StoredPage => !!p).sort((a, b) => a.seq - b.seq);
	}

	async put(page: StoredPage, order: string[]): Promise<void> {
		await kv.set(this.#k(page.id), page);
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
