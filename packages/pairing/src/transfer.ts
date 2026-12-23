/**
 * Page transfer between phone (Outbox) and PC (Inbox) over any reliable,
 * ordered channel: a WebRTC data channel, or the encrypted relay.
 *
 * The PC pulls. The phone announces each page (sizes, checksums); the PC asks
 * for what it lacks from the byte it already has; the phone streams chunks;
 * the PC verifies the SHA-256 and confirms. After a drop the phone announces
 * its inventory again and the PC asks only for what's missing, so a transfer
 * resumes where it stopped. A small preview goes before the full photo so the
 * page shows on the PC right away.
 */
import { type Bytes, fromHex, toHex } from './bytes';
import { sha256Hex } from './crypto';
import { Emitter } from './emitter';

export type Part = 'preview' | 'full';

/** What a reliable, ordered channel must offer. */
export interface Channel {
	send(data: string | Bytes): void;
	readonly bufferedAmount: number;
	/** Resolves when the channel has room for more data. */
	drain(): Promise<void>;
	/** Largest binary message accepted. */
	readonly maxMessageSize: number;
}

export interface PartMeta {
	size: number;
	sha256: string;
	mime: string;
}

export interface PageMeta {
	id: string;
	/** Order in which the phone captured pages. */
	seq: number;
	preview: PartMeta;
	full: PartMeta;
	width: number;
	height: number;
	/** Set when this page is a retake of an earlier one. */
	replaces?: string;
}

export type Message =
	| { t: 'pages'; pages: PageMeta[] }
	| { t: 'want'; id: string; part: Part; from: number }
	| { t: 'got'; id: string; part: Part; ok: boolean }
	| { t: 'remove'; id: string }
	| { t: 'retake'; id: string };

const CHUNK = 1;
const HEADER = 1 + 1 + 16 + 4;

const isHex32 = (s: unknown): s is string => typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);
const isPart = (s: unknown): s is Part => s === 'preview' || s === 'full';
const isPartMeta = (m: unknown): m is PartMeta => {
	const p = m as PartMeta;
	return (
		typeof p === 'object' &&
		p !== null &&
		Number.isInteger(p.size) &&
		p.size >= 0 &&
		/^[0-9a-f]{64}$/.test(p.sha256) &&
		typeof p.mime === 'string'
	);
};

export function parseMessage(text: string): Message | null {
	let m: Record<string, unknown>;
	try {
		m = JSON.parse(text) as Record<string, unknown>;
	} catch {
		return null;
	}
	switch (m.t) {
		case 'pages': {
			if (!Array.isArray(m.pages)) return null;
			const ok = m.pages.every((p: PageMeta) => {
				return (
					isHex32(p?.id) &&
					Number.isInteger(p.seq) &&
					isPartMeta(p.preview) &&
					isPartMeta(p.full) &&
					Number.isInteger(p.width) &&
					Number.isInteger(p.height) &&
					(p.replaces === undefined || isHex32(p.replaces))
				);
			});
			return ok ? { t: 'pages', pages: m.pages as PageMeta[] } : null;
		}
		case 'want':
			return isHex32(m.id) && isPart(m.part) && Number.isInteger(m.from) && (m.from as number) >= 0
				? { t: 'want', id: m.id, part: m.part, from: m.from as number }
				: null;
		case 'got':
			return isHex32(m.id) && isPart(m.part) && typeof m.ok === 'boolean'
				? { t: 'got', id: m.id, part: m.part, ok: m.ok }
				: null;
		case 'remove':
		case 'retake':
			return isHex32(m.id) ? { t: m.t, id: m.id } : null;
		default:
			return null;
	}
}

export function encodeChunk(id: string, part: Part, offset: number, data: Uint8Array): Bytes {
	const out = new Uint8Array(HEADER + data.length);
	out[0] = CHUNK;
	out[1] = part === 'full' ? 1 : 0;
	out.set(fromHex(id), 2);
	new DataView(out.buffer).setUint32(18, offset);
	out.set(data, HEADER);
	return out;
}

export function decodeChunk(
	buf: Uint8Array
): { id: string; part: Part; offset: number; data: Bytes } | null {
	if (buf.length < HEADER || buf[0] !== CHUNK) return null;
	return {
		part: buf[1] === 1 ? 'full' : 'preview',
		id: toHex(buf.subarray(2, 18)),
		offset: new DataView(buf.buffer, buf.byteOffset, buf.byteLength).getUint32(18),
		data: buf.slice(HEADER)
	};
}

// ---------------------------------------------------------------- phone side

export interface OutboxPage {
	meta: PageMeta;
	preview: Blob;
	full: Blob;
}

export interface OutboxEvents extends Record<string, unknown> {
	/** Bytes of a part the PC has asked for and been sent so far. */
	progress: { id: string; part: Part; sent: number; size: number };
	/** The PC verified a part. */
	confirmed: { id: string; part: Part };
	/** The PC reported a checksum mismatch; it will ask again. */
	mismatch: { id: string; part: Part };
	retake: string;
	/** The PC deleted this page; the phone should drop it too. */
	removed: string;
	error: Error;
}

/** Serves pages to the PC on request. The caller keeps the pages (e.g. in IndexedDB). */
export class Outbox extends Emitter<OutboxEvents> {
	#pages = new Map<string, OutboxPage>();
	#channel: Channel | null = null;
	#queue: { id: string; part: Part; from: number }[] = [];
	#pumping = false;
	#generation = 0;

	add(page: OutboxPage): void {
		this.#pages.set(page.meta.id, page);
		this.#announce([page.meta]);
	}

	remove(id: string): void {
		this.#pages.delete(id);
		this.#queue = this.#queue.filter((q) => q.id !== id);
		this.#send({ t: 'remove', id });
	}

	/** Stop serving a page without telling the PC (it was replaced by a retake). */
	forget(id: string): void {
		this.#pages.delete(id);
		this.#queue = this.#queue.filter((q) => q.id !== id);
	}

	/** Attach a (new) channel. Announces every page so the PC can resume. */
	attach(channel: Channel): void {
		this.#channel = channel;
		this.#generation++;
		this.#queue = [];
		this.#announce([...this.#pages.values()].map((p) => p.meta));
	}

	detach(): void {
		this.#channel = null;
		this.#generation++;
		this.#queue = [];
	}

	/** Feed every text message received on the channel. */
	handle(msg: Message): void {
		switch (msg.t) {
			case 'want':
				if (!this.#pages.has(msg.id)) {
					this.#send({ t: 'remove', id: msg.id });
					return;
				}
				// Previews jump the queue so new pages appear on the PC quickly.
				if (msg.part === 'preview') this.#queue.unshift(msg);
				else this.#queue.push(msg);
				void this.#pump();
				break;
			case 'got':
				this.emit(msg.ok ? 'confirmed' : 'mismatch', { id: msg.id, part: msg.part });
				break;
			case 'retake':
				this.emit('retake', msg.id);
				break;
			case 'remove':
				if (this.#pages.delete(msg.id)) {
					this.#queue = this.#queue.filter((q) => q.id !== msg.id);
					this.emit('removed', msg.id);
				}
				break;
		}
	}

	#announce(pages: PageMeta[]): void {
		if (pages.length) this.#send({ t: 'pages', pages });
	}

	#send(msg: Message): void {
		this.#channel?.send(JSON.stringify(msg));
	}

	async #pump(): Promise<void> {
		if (this.#pumping) return;
		this.#pumping = true;
		const gen = this.#generation;
		try {
			while (this.#queue.length && gen === this.#generation) {
				const req = this.#queue.shift()!;
				const page = this.#pages.get(req.id);
				const ch = this.#channel;
				if (!page || !ch) continue;
				const blob = req.part === 'full' ? page.full : page.preview;
				const step = Math.max(1024, ch.maxMessageSize - HEADER);
				for (let off = req.from; off < blob.size; off += step) {
					if (gen !== this.#generation || !this.#pages.has(req.id)) return;
					await ch.drain();
					if (gen !== this.#generation) return;
					const end = Math.min(off + step, blob.size);
					const data = new Uint8Array(await blob.slice(off, end).arrayBuffer());
					ch.send(encodeChunk(req.id, req.part, off, data));
					this.emit('progress', { id: req.id, part: req.part, sent: end, size: blob.size });
				}
			}
		} catch (err) {
			this.emit('error', err instanceof Error ? err : new Error(String(err)));
		} finally {
			this.#pumping = false;
			if (this.#queue.length && gen === this.#generation) void this.#pump();
		}
	}
}

// ---------------------------------------------------------------- PC side

export interface InboxPage {
	meta: PageMeta;
	preview?: Blob;
	full?: Blob;
}

export interface InboxEvents extends Record<string, unknown> {
	/** A page was announced (new, or a retake replacing `meta.replaces`). */
	announced: PageMeta;
	progress: { id: string; part: Part; received: number; size: number };
	/** A part arrived complete and its checksum matched. */
	received: { id: string; part: Part; blob: Blob };
	removed: string;
	/** A part failed its checksum and is being fetched again. */
	corrupt: { id: string; part: Part };
}

interface Partial {
	chunks: Bytes[];
	received: number;
}

/** Asks for pages, assembles chunks, verifies checksums. */
export class Inbox extends Emitter<InboxEvents> {
	readonly pages = new Map<string, InboxPage>();
	/** Pages deleted on the PC. If the phone announces one again, it is told to drop it. */
	readonly dropped = new Set<string>();
	#partial = new Map<string, Partial>();
	#channel: Channel | null = null;
	#verifying = new Set<string>();

	/** Restore pages kept from an earlier session (e.g. after a refresh). */
	restore(pages: InboxPage[]): void {
		for (const p of pages) this.pages.set(p.meta.id, p);
	}

	attach(channel: Channel): void {
		this.#channel = channel;
	}

	detach(): void {
		this.#channel = null;
	}

	/** Delete a page on the PC and ask the phone to delete it too. */
	drop(id: string): void {
		this.forget(id);
		this.dropped.add(id);
		this.#send({ t: 'remove', id });
	}

	/** Forget a page locally (e.g. replaced by a retake). Doesn't tell the phone. */
	forget(id: string): void {
		this.pages.delete(id);
		this.#partial.delete(key(id, 'preview'));
		this.#partial.delete(key(id, 'full'));
	}

	/** Ask the phone to shoot a page again. */
	retake(id: string): void {
		this.#send({ t: 'retake', id });
	}

	handle(msg: Message): void {
		switch (msg.t) {
			case 'pages':
				for (const meta of msg.pages) {
					if (this.dropped.has(meta.id)) this.#send({ t: 'remove', id: meta.id });
					else this.#onPage(meta);
				}
				break;
			case 'remove':
				if (this.pages.delete(msg.id)) this.emit('removed', msg.id);
				this.#partial.delete(key(msg.id, 'preview'));
				this.#partial.delete(key(msg.id, 'full'));
				break;
		}
	}

	handleChunk(buf: Uint8Array): void {
		const c = decodeChunk(buf);
		if (!c) return;
		const page = this.pages.get(c.id);
		if (!page) return;
		const k = key(c.id, c.part);
		const partial = this.#partial.get(k);
		// Ignore anything that isn't the next expected byte (e.g. leftovers from before a drop).
		if (!partial || c.offset !== partial.received) return;
		partial.chunks.push(c.data);
		partial.received += c.data.length;
		const meta = page.meta[c.part];
		this.emit('progress', { id: c.id, part: c.part, received: partial.received, size: meta.size });
		if (partial.received >= meta.size) void this.#verify(page, c.part, partial);
	}

	#onPage(meta: PageMeta): void {
		const existing = this.pages.get(meta.id);
		if (!existing) {
			this.pages.set(meta.id, { meta });
			this.emit('announced', meta);
		}
		const page = this.pages.get(meta.id)!;
		for (const part of ['preview', 'full'] as const) {
			if (page[part]) {
				this.#send({ t: 'got', id: meta.id, part, ok: true });
				continue;
			}
			const k = key(meta.id, part);
			if (this.#verifying.has(k)) continue;
			let partial = this.#partial.get(k);
			if (!partial) this.#partial.set(k, (partial = { chunks: [], received: 0 }));
			this.#send({ t: 'want', id: meta.id, part, from: partial.received });
		}
	}

	async #verify(page: InboxPage, part: Part, partial: Partial): Promise<void> {
		const k = key(page.meta.id, part);
		this.#partial.delete(k);
		this.#verifying.add(k);
		const meta = page.meta[part];
		const blob = new Blob(partial.chunks, { type: meta.mime });
		const ok =
			blob.size === meta.size && (await sha256Hex(await blob.arrayBuffer())) === meta.sha256;
		this.#verifying.delete(k);
		if (!this.pages.has(page.meta.id)) return;
		this.#send({ t: 'got', id: page.meta.id, part, ok });
		if (ok) {
			page[part] = blob;
			this.emit('received', { id: page.meta.id, part, blob });
		} else {
			this.emit('corrupt', { id: page.meta.id, part });
			this.#partial.set(k, { chunks: [], received: 0 });
			this.#send({ t: 'want', id: page.meta.id, part, from: 0 });
		}
	}

	#send(msg: Message): void {
		this.#channel?.send(JSON.stringify(msg));
	}
}

const key = (id: string, part: Part) => `${id}:${part}`;
