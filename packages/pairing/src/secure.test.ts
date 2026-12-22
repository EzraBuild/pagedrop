import { describe, expect, it } from 'vitest';
import type { Bytes } from './bytes';
import { createSecret, deriveSession } from './crypto';
import { Emitter } from './emitter';
import type { RoomClient, RoomEvents } from './room';
import { SecureRoom } from './secure';

/** Two fake room clients wired to each other, standing in for the server. */
class FakeRoom extends Emitter<RoomEvents> {
	other: FakeRoom | null = null;
	sentBytes = 0;
	constructor(readonly peerId: string) {
		super();
	}
	send(_to: string, payload: Uint8Array) {
		this.sentBytes += payload.length;
		this.other?.emit('data', { from: this.peerId, payload: payload as Bytes });
		return true;
	}
}

async function pair() {
	const keys = await deriveSession(createSecret());
	const hostRoom = new FakeRoom('aaaaaaaaaaaaaaaa');
	const guestRoom = new FakeRoom('bbbbbbbbbbbbbbbb');
	hostRoom.other = guestRoom;
	guestRoom.other = hostRoom;
	const host = new SecureRoom(hostRoom as unknown as RoomClient, keys.key, 'host');
	const guest = new SecureRoom(guestRoom as unknown as RoomClient, keys.key, 'guest');
	return { host, guest, hostRoom };
}

const next = <T>(subscribe: (fn: (v: T) => void) => void) =>
	new Promise<T>((resolve) => subscribe(resolve));

describe('SecureRoom', () => {
	it('delivers JSON and bytes in order, encrypted on the wire', async () => {
		const { host, guest, hostRoom } = await pair();
		const got: unknown[] = [];
		guest.on('message', ({ msg }) => got.push(msg));
		const done = next<void>((fn) => guest.on('bytes', () => fn()));
		await host.send('bbbbbbbbbbbbbbbb', { k: 'offer', sdp: 'x' });
		await host.send('bbbbbbbbbbbbbbbb', { n: 2 });
		await host.sendBytes('bbbbbbbbbbbbbbbb', new Uint8Array(100));
		await done;
		expect(got).toEqual([{ k: 'offer', sdp: 'x' }, { n: 2 }]);
		// 1 kind byte + 12 IV + 16 tag of overhead per message.
		expect(hostRoom.sentBytes).toBeGreaterThan(100 + 29);
	});

	it('rejects a message from someone without the key', async () => {
		const { guest } = await pair();
		const rejected = next<{ from: string }>((fn) => guest.on('rejected', fn));
		const stranger = await deriveSession(createSecret());
		const room = new FakeRoom('cccccccccccccccc');
		room.other = guest.room as unknown as FakeRoom;
		const mallory = new SecureRoom(room as unknown as RoomClient, stranger.key, 'host');
		await mallory.send('bbbbbbbbbbbbbbbb', { k: 'offer', sdp: 'evil' });
		expect((await rejected).from).toBe('cccccccccccccccc');
	});
});
