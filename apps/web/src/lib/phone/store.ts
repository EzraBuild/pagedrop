/**
 * The phone's pages, kept in IndexedDB until the PC confirms it has them, so a
 * reload, a locked screen or a dropped connection never loses a photo.
 * Keys are scoped to the session: `phone:<sid>:index`, `phone:<sid>:<id>`, and
 * `phone:<sid>:info` (when a tab last opened it, how many pages are unsent).
 * Photos are stored as ArrayBuffers (see toStored) so Private Browsing works.
 *
 * Nothing stays for good. The phone wipes a session's pages when it ends, and
 * sweeps away what other sessions left once no PC can ask for it: their room
 * has closed, or every page reached the PC and no tab has the session open.
 */
import { ROOM_LIFETIME_MS } from '@pagedrop/pairing';
import { forgetDevice } from '#lib/device.js';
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

interface Info {
	/** When a tab last opened this session (ms since epoch). */
	seen: number;
	/** Pages the PC hasn't confirmed yet. */
	unsent: number;
}

const PREFIX = 'phone:';
const lockName = (sid: string) => `pagedrop:phone:${sid}`;

export class PhoneStore {
	#sid: string;
	#seen = Date.now();
	/** Page id → delivered, to keep the unsent count in `info` current. */
	#delivered = new Map<string, boolean>();

	constructor(secret: string) {
		this.#sid = secret.slice(0, 8);
	}

	#k(id: string) {
		return `${PREFIX}${this.#sid}:${id}`;
	}

	#info(): { set: string; value: Info } {
		const unsent = [...this.#delivered.values()].filter((d) => !d).length;
		return { set: this.#k('info'), value: { seen: this.#seen, unsent } };
	}

	/**
	 * Marks this session as open in this tab for as long as the tab lives, so a
	 * sweep in another tab leaves it alone. Resolves once the mark is in place.
	 */
	hold(): Promise<void> {
		const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
		if (!locks) return Promise.resolve();
		return new Promise((granted) => {
			void locks.request(lockName(this.#sid), { mode: 'shared' }, () => {
				granted();
				return new Promise(() => {});
			});
		});
	}

	async load(): Promise<StoredPage[]> {
		const ids = (await kv.get<string[]>(this.#k('index'))) ?? [];
		const records = (await Promise.all(ids.map((id) => kv.get<Record>(this.#k(id))))).filter(
			(r): r is Record => !!r
		);
		for (const r of records) this.#delivered.set(r.id, r.delivered);
		await kv.batch([this.#info()]);
		return records
			.map((r) => ({ ...r, preview: fromStored(r.preview), full: fromStored(r.full) }))
			.sort((a, b) => a.seq - b.seq);
	}

	async put(page: StoredPage, order: string[]): Promise<void> {
		const record: Record = {
			...page,
			preview: await toStored(page.preview),
			full: await toStored(page.full)
		};
		this.#delivered.set(page.id, page.delivered);
		await kv.batch([
			{ set: this.#k(page.id), value: record },
			{ set: this.#k('index'), value: order },
			this.#info()
		]);
	}

	async remove(id: string, order: string[]): Promise<void> {
		this.#delivered.delete(id);
		await kv.batch([{ del: this.#k(id) }, { set: this.#k('index'), value: order }, this.#info()]);
	}

	/** Deletes everything this session kept on the phone. */
	async wipe(): Promise<void> {
		this.#delivered.clear();
		forgetDevice(this.#sid);
		await kv.delPrefix(this.#k(''));
	}

	/**
	 * Deletes what other sessions left behind when no PC can ask for it any
	 * more: their room has closed, or every page reached the PC and no tab has
	 * the session open. Unsent pages of a recent session stay: its tab may be
	 * restored and send them. Returns how many sessions were swept.
	 */
	async sweep(now = Date.now()): Promise<number> {
		const sids = new Set(
			(await kv.keys(PREFIX))
				.map((k) => k.split(':')[1])
				.filter((s): s is string => !!s && s !== this.#sid)
		);
		if (!sids.size) return 0;
		const locks = typeof navigator !== 'undefined' ? navigator.locks : undefined;
		const open = locks ? new Set(((await locks.query()).held ?? []).map((l) => l.name)) : null;
		let swept = 0;
		for (const sid of sids) {
			const info = await kv.get<Info>(`${PREFIX}${sid}:info`);
			const roomClosed = !info || now - info.seen >= ROOM_LIFETIME_MS;
			const done = !!info && info.unsent === 0 && !!open && !open.has(lockName(sid));
			if (!roomClosed && !done) continue;
			await kv.delPrefix(`${PREFIX}${sid}:`);
			forgetDevice(sid);
			swept++;
		}
		return swept;
	}
}
