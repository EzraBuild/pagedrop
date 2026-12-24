import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { encodeFrame } from './frames';
import { RoomClient, resolveSignalUrl, type RoomState } from './room';

class FakeSocket {
	static all: FakeSocket[] = [];
	readyState = 0;
	binaryType = 'blob';
	sent: unknown[] = [];
	onmessage: ((ev: { data: unknown }) => void) | null = null;
	onclose: ((ev: { code: number }) => void) | null = null;
	constructor(public url: string) {
		FakeSocket.all.push(this);
	}
	send(data: unknown) {
		this.sent.push(data);
	}
	close() {
		this.readyState = 3;
	}
	// test helpers
	serverText(obj: unknown) {
		this.readyState = 1;
		this.onmessage?.({ data: JSON.stringify(obj) });
	}
	serverClose(code: number) {
		this.readyState = 3;
		this.onclose?.({ code });
	}
}

const ROOM = '0123456789abcdef0123456789abcdef';
const ME = 'aaaaaaaaaaaaaaaa';
const PC = 'bbbbbbbbbbbbbbbb';

function client() {
	return new RoomClient({
		url: 'wss://signal.test',
		roomId: ROOM,
		role: 'guest',
		peerId: ME,
		WebSocket: FakeSocket as unknown as typeof WebSocket
	});
}

beforeEach(() => {
	FakeSocket.all = [];
	vi.useFakeTimers();
});
afterEach(() => vi.useRealTimers());

describe('resolveSignalUrl', () => {
	it('builds the room URL from an absolute base', () => {
		expect(resolveSignalUrl('wss://signal.test/', ROOM, 'host', PC)).toBe(
			`wss://signal.test/v1/rooms/${ROOM}?role=host&peer=${PC}`
		);
	});

	it('turns a same-origin path into a ws URL', () => {
		vi.stubGlobal('location', { href: 'https://192.168.1.5:5173/lab' });
		expect(resolveSignalUrl('/signal', ROOM, 'guest', ME)).toBe(
			`wss://192.168.1.5:5173/signal/v1/rooms/${ROOM}?role=guest&peer=${ME}`
		);
		vi.unstubAllGlobals();
	});
});

describe('RoomClient', () => {
	it('opens, tracks peers and delivers frames', () => {
		const c = client();
		const states: RoomState[] = [];
		const joins: string[] = [];
		const data: string[] = [];
		c.on('state', (s) => states.push(s));
		c.on('join', (p) => joins.push(p.id));
		c.on('data', ({ from, payload }) => data.push(`${from}:${payload.length}`));
		c.connect();
		const ws = FakeSocket.all[0]!;
		ws.serverText({ t: 'welcome', you: ME, peers: [{ id: PC, role: 'host' }] });
		ws.onmessage?.({ data: encodeFrame(PC, new Uint8Array(5)).buffer });
		expect(states).toEqual(['connecting', 'open']);
		expect(joins).toEqual([PC]);
		expect(data).toEqual([`${PC}:5`]);
		expect(c.send(PC, new Uint8Array(3))).toBe(true);
		expect((ws.sent[0] as Uint8Array).length).toBe(11);
	});

	it('reconnects after an unexpected close and reports peers as gone', () => {
		const c = client();
		const leaves: string[] = [];
		c.on('leave', (id) => leaves.push(id));
		c.connect();
		FakeSocket.all[0]!.serverText({ t: 'welcome', you: ME, peers: [{ id: PC, role: 'host' }] });
		FakeSocket.all[0]!.serverClose(1006);
		expect(c.state).toBe('reconnecting');
		expect(leaves).toEqual([PC]);
		vi.advanceTimersByTime(400);
		expect(FakeSocket.all).toHaveLength(2);
	});

	it('stops for good when the room is full', () => {
		const c = client();
		const fatal: string[] = [];
		c.on('fatal', (f) => fatal.push(f));
		c.connect();
		FakeSocket.all[0]!.serverClose(4003);
		vi.advanceTimersByTime(10_000);
		expect(fatal).toEqual(['room-full']);
		expect(c.state).toBe('closed');
		expect(FakeSocket.all).toHaveLength(1);
	});

	it('stops for good when the PC ended the session', () => {
		const c = client();
		const fatal: string[] = [];
		c.on('fatal', (f) => fatal.push(f));
		c.connect();
		FakeSocket.all[0]!.serverClose(4011);
		vi.advanceTimersByTime(10_000);
		expect(fatal).toEqual(['ended']);
		expect(c.state).toBe('closed');
		expect(FakeSocket.all).toHaveLength(1);
	});

	it('end() asks the server to end the room, then closes', () => {
		const c = client();
		c.connect();
		const ws = FakeSocket.all[0]!;
		ws.serverText({ t: 'welcome', you: ME, peers: [] });
		c.end();
		expect(ws.sent).toContain('end');
		expect(ws.readyState).toBe(3);
		expect(c.state).toBe('closed');
	});

	it('does not send before the socket is open', () => {
		const c = client();
		c.connect();
		expect(c.send(PC, new Uint8Array(1))).toBe(false);
	});
});
