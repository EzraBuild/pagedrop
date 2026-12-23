import { describe, expect, it } from 'vitest';
import { type Bytes, fromUtf8, randomBytes, randomHex } from './bytes';
import { createSecret, deriveSession, sha256Hex } from './crypto';
import { Emitter } from './emitter';
import type { RoomClient, RoomEvents } from './room';
import { SecureRoom } from './secure';
import { Inbox, Outbox, type OutboxPage } from './transfer';
import { RELAY_MAX_MESSAGE, RelayTransport, isRelayText } from './transport';

/** Two fake room clients wired to each other, standing in for the server. */
class FakeRoom extends Emitter<RoomEvents> {
	other: FakeRoom | null = null;
	up = true;
	bufferedAmount = 0;
	wire: Bytes[] = [];
	constructor(readonly peerId: string) {
		super();
	}
	send(_to: string, payload: Uint8Array) {
		if (!this.up) return false;
		if (payload.length > 256 * 1024 - 8) throw new Error('frame too big for the server');
		this.wire.push(payload as Bytes);
		const copy = payload.slice();
		queueMicrotask(() => this.other?.emit('data', { from: this.peerId, payload: copy }));
		return true;
	}
}

/** The phone's outbox and the PC's inbox connected through sealed room messages. */
async function relayPair() {
	const { key } = await deriveSession(createSecret());
	const pcRoom = new FakeRoom('aaaaaaaaaaaaaaaa');
	const phoneRoom = new FakeRoom('bbbbbbbbbbbbbbbb');
	pcRoom.other = phoneRoom;
	phoneRoom.other = pcRoom;
	const pcSecure = new SecureRoom(pcRoom as unknown as RoomClient, key, 'host');
	const phoneSecure = new SecureRoom(phoneRoom as unknown as RoomClient, key, 'guest');
	const outbox = new Outbox();
	const inbox = new Inbox();

	const connect = () => {
		const pc = new RelayTransport(pcSecure, phoneRoom.peerId);
		const phone = new RelayTransport(phoneSecure, pcRoom.peerId);
		// What the sessions do: route the peer's relayed messages to the transport.
		pcSecure.on('message', ({ msg }) => isRelayText(msg) && pc.receiveText(msg.d));
		pcSecure.on('bytes', ({ bytes }) => pc.receiveBytes(bytes));
		phoneSecure.on('message', ({ msg }) => isRelayText(msg) && phone.receiveText(msg.d));
		phoneSecure.on('bytes', ({ bytes }) => phone.receiveBytes(bytes));
		inbox.attach(
			pc.connect({ onMessage: (m) => inbox.handle(m), onChunk: (b) => inbox.handleChunk(b) })
		);
		outbox.attach(phone.connect({ onMessage: (m) => outbox.handle(m), onChunk: () => {} }));
		pc.onClose(() => inbox.detach());
		phone.onClose(() => outbox.detach());
		return { pc, phone };
	};
	return { pcRoom, phoneRoom, outbox, inbox, connect };
}

async function page(seq: number, fullSize: number): Promise<OutboxPage> {
	const full = randomBytes(fullSize);
	const preview = randomBytes(3000);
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

const until = async (cond: () => boolean, ms = 10_000) => {
	const end = Date.now() + ms;
	while (!cond()) {
		if (Date.now() > end) throw new Error('timed out');
		await new Promise((r) => setTimeout(r, 5));
	}
};

const bytesOf = async (b?: Blob) => new Uint8Array(await b!.arrayBuffer());

describe('RelayTransport', () => {
	it('carries a whole transfer as sealed room messages the server cannot read', async () => {
		const { outbox, inbox, connect, phoneRoom } = await relayPair();
		connect();
		const pages = [await page(1, 600_000), await page(2, 300_000)];
		for (const p of pages) outbox.add(p);
		await until(() => pages.every((p) => !!inbox.pages.get(p.meta.id)?.full));
		for (const p of pages) {
			expect(await bytesOf(inbox.pages.get(p.meta.id)!.full)).toEqual(await bytesOf(p.full));
		}
		// Chunks were cut to the relay's size, and nothing on the wire is readable.
		const biggest = Math.max(...phoneRoom.wire.map((b) => b.length));
		expect(biggest).toBeLessThanOrEqual(RELAY_MAX_MESSAGE + 64);
		const text = phoneRoom.wire.map((b) => fromUtf8(b)).join('');
		expect(text).not.toContain(pages[0]!.meta.id);
		expect(text).not.toContain('image/jpeg');
	});

	it('stops when the socket is down, and a new transport resumes where it left off', async () => {
		const { outbox, inbox, connect, phoneRoom } = await relayPair();
		const first = connect();
		const p = await page(1, 2_000_000);
		outbox.add(p);
		await until(() => phoneRoom.wire.length > 6);
		phoneRoom.up = false;
		await until(() => first.phone.closed);
		expect(inbox.pages.get(p.meta.id)?.full).toBeUndefined();
		first.pc.stop();

		phoneRoom.up = true;
		const sentBefore = phoneRoom.wire.reduce((n, b) => n + b.length, 0);
		connect();
		await until(() => !!inbox.pages.get(p.meta.id)?.full);
		expect(await bytesOf(inbox.pages.get(p.meta.id)!.full)).toEqual(await bytesOf(p.full));
		// Only the missing part was sent again, not the whole photo twice.
		const sentAfter = phoneRoom.wire.reduce((n, b) => n + b.length, 0) - sentBefore;
		expect(sentAfter).toBeLessThan(2_000_000 + 100_000);
	});

	it('refuses to send once stopped', async () => {
		const { connect } = await relayPair();
		const { phone } = connect();
		const ch = phone.connect({ onMessage: () => {}, onChunk: () => {} });
		phone.stop();
		expect(() => ch.send('{}')).toThrow('Channel closed');
		await expect(ch.drain()).rejects.toThrow('Channel closed');
		let called = false;
		phone.onClose(() => (called = true));
		expect(called).toBe(true);
	});
});
