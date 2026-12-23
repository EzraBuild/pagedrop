import { describe, expect, it } from 'vitest';
import { type Bytes, randomBytes, randomHex } from './bytes';
import { sha256Hex } from './crypto';
import {
	type Channel,
	Inbox,
	Outbox,
	type OutboxPage,
	decodeChunk,
	encodeChunk,
	parseMessage
} from './transfer';

/** Two ends of an in-memory, ordered channel. `cut()` drops everything in flight. */
function link(maxMessageSize = 16 * 1024, tamper?: (b: Bytes) => Bytes) {
	let alive = true;
	const make = (deliver: (d: string | Bytes) => void): Channel => ({
		send: (d) => {
			if (!alive) return;
			const copy = typeof d === 'string' ? d : tamper ? tamper(d.slice()) : d.slice();
			queueMicrotask(() => alive && deliver(copy));
		},
		bufferedAmount: 0,
		drain: () => Promise.resolve(),
		maxMessageSize
	});
	return {
		make,
		cut: () => {
			alive = false;
		}
	};
}

function wire(
	outbox: Outbox,
	inbox: Inbox,
	opts?: { tamper?: (b: Bytes) => Bytes; size?: number }
) {
	const l = link(opts?.size, opts?.tamper);
	const toPc = l.make((d) =>
		typeof d === 'string' ? inbox.handle(parseMessage(d)!) : inbox.handleChunk(d)
	);
	const toPhone = l.make((d) => typeof d === 'string' && outbox.handle(parseMessage(d)!));
	inbox.attach(toPhone);
	outbox.attach(toPc);
	return l;
}

async function page(seq: number, fullSize: number): Promise<OutboxPage> {
	const full = randomBytes(fullSize);
	const preview = randomBytes(2000);
	return {
		meta: {
			id: randomHex(16),
			seq,
			width: 4032,
			height: 3024,
			preview: { size: preview.length, sha256: await sha256Hex(preview), mime: 'image/jpeg' },
			full: { size: full.length, sha256: await sha256Hex(full), mime: 'image/jpeg' }
		},
		preview: new Blob([preview]),
		full: new Blob([full])
	};
}

const until = async (cond: () => boolean, ms = 5000) => {
	const end = Date.now() + ms;
	while (!cond()) {
		if (Date.now() > end) throw new Error('timed out');
		await new Promise((r) => setTimeout(r, 5));
	}
};

const bytesOf = async (b?: Blob) => new Uint8Array(await b!.arrayBuffer());

describe('chunk framing', () => {
	it('round-trips a chunk header', () => {
		const id = randomHex(16);
		const c = decodeChunk(encodeChunk(id, 'full', 123456, new Uint8Array([1, 2, 3])))!;
		expect(c).toMatchObject({ id, part: 'full', offset: 123456 });
		expect([...c.data]).toEqual([1, 2, 3]);
		expect(decodeChunk(new Uint8Array(5))).toBeNull();
	});

	it('rejects malformed messages', () => {
		expect(parseMessage('{"t":"want","id":"x","part":"full","from":0}')).toBeNull();
		expect(
			parseMessage('{"t":"want","id":"' + 'a'.repeat(32) + '","part":"full","from":-1}')
		).toBeNull();
		expect(parseMessage('{"t":"pages","pages":[{"id":"nope"}]}')).toBeNull();
		expect(parseMessage('nope')).toBeNull();
	});
});

describe('Outbox to Inbox', () => {
	it('delivers previews first, then full photos, verified', async () => {
		const outbox = new Outbox();
		const inbox = new Inbox();
		const order: string[] = [];
		inbox.on('received', ({ id, part }) => order.push(`${id.slice(0, 4)}:${part}`));
		wire(outbox, inbox);
		const pages = [await page(1, 200_000), await page(2, 150_000)];
		for (const p of pages) outbox.add(p);
		await until(() => order.length === 4);
		for (const p of pages) {
			const got = inbox.pages.get(p.meta.id)!;
			expect(await bytesOf(got.full)).toEqual(await bytesOf(p.full));
			expect(await bytesOf(got.preview)).toEqual(await bytesOf(p.preview));
		}
		// Both previews arrive before the second full photo.
		expect(order.indexOf(`${pages[1]!.meta.id.slice(0, 4)}:preview`)).toBeLessThan(
			order.indexOf(`${pages[1]!.meta.id.slice(0, 4)}:full`)
		);
	});

	it('resumes after the connection drops mid-photo', async () => {
		const outbox = new Outbox();
		const inbox = new Inbox();
		let sentBytes = 0;
		outbox.on('progress', ({ part }) => part === 'full' && (sentBytes += 1));
		const first = wire(outbox, inbox, { size: 8 * 1024 });
		const p = await page(1, 400_000);
		outbox.add(p);
		let received = 0;
		let atDrop = 0;
		inbox.on('progress', ({ part, received: r }) => {
			if (part !== 'full') return;
			received = r;
			if (!atDrop && r > 100_000) {
				atDrop = r;
				first.cut();
				outbox.detach();
				inbox.detach();
			}
		});
		await until(() => atDrop > 0);
		expect(atDrop).toBeLessThan(400_000);
		expect(inbox.pages.get(p.meta.id)?.full).toBeUndefined();
		void received;

		const chunksBefore = sentBytes;
		wire(outbox, inbox, { size: 8 * 1024 });
		await until(() => !!inbox.pages.get(p.meta.id)?.full);
		expect(await bytesOf(inbox.pages.get(p.meta.id)!.full)).toEqual(await bytesOf(p.full));
		// The second connection only sent what was missing (plus at most a chunk in flight).
		const resentChunks = sentBytes - chunksBefore;
		expect(resentChunks * (8 * 1024 - 22)).toBeLessThan(400_000 - atDrop + 2 * 8 * 1024);
	});

	it('fetches a part again when its checksum fails', async () => {
		const outbox = new Outbox();
		const inbox = new Inbox();
		let corruptOnce = true;
		const corrupt: string[] = [];
		inbox.on('corrupt', ({ part }) => corrupt.push(part));
		wire(outbox, inbox, {
			tamper: (b) => {
				if (corruptOnce && b[1] === 1 && b.length > 100) {
					corruptOnce = false;
					b[50]! ^= 0xff;
				}
				return b;
			}
		});
		const p = await page(1, 50_000);
		outbox.add(p);
		await until(() => !!inbox.pages.get(p.meta.id)?.full);
		expect(corrupt).toEqual(['full']);
		expect(await bytesOf(inbox.pages.get(p.meta.id)!.full)).toEqual(await bytesOf(p.full));
	});

	it('tells the PC when the phone deletes a page, and confirms delivered pages', async () => {
		const outbox = new Outbox();
		const inbox = new Inbox();
		const confirmed: string[] = [];
		outbox.on('confirmed', ({ part }) => confirmed.push(part));
		wire(outbox, inbox);
		const p = await page(1, 10_000);
		outbox.add(p);
		await until(() => confirmed.length === 2);
		const removed: string[] = [];
		inbox.on('removed', (id) => removed.push(id));
		outbox.remove(p.meta.id);
		await until(() => removed.length === 1);
		expect(inbox.pages.has(p.meta.id)).toBe(false);
	});

	it('a page deleted on the PC is deleted on the phone, even after a reconnect', async () => {
		const outbox = new Outbox();
		const inbox = new Inbox();
		const removedOnPhone: string[] = [];
		outbox.on('removed', (id) => removedOnPhone.push(id));
		const first = wire(outbox, inbox);
		const keep = await page(1, 10_000);
		const gone = await page(2, 10_000);
		outbox.add(keep);
		outbox.add(gone);
		await until(() => !!inbox.pages.get(gone.meta.id)?.full);

		// The phone is away when the PC deletes the page...
		first.cut();
		outbox.detach();
		inbox.detach();
		inbox.drop(gone.meta.id);
		expect(inbox.pages.has(gone.meta.id)).toBe(false);

		// ...and re-announces it on reconnect: the PC repeats the delete instead of re-adding it.
		wire(outbox, inbox);
		await until(() => removedOnPhone.length === 1);
		expect(removedOnPhone).toEqual([gone.meta.id]);
		expect(inbox.pages.has(gone.meta.id)).toBe(false);
		expect(inbox.pages.has(keep.meta.id)).toBe(true);
	});
});
