/**
 * WebSocket client for one room on the signaling server. Reconnects on its own
 * with backoff, keeps the connection alive, and tracks who else is in the room.
 */
import type { Bytes } from './bytes';
import { randomHex } from './bytes';
import { Emitter } from './emitter';
import {
	CloseCode,
	END_FRAME,
	type ErrorCode,
	type PeerInfo,
	type Role,
	decodeFrame,
	encodeFrame,
	parseNotice
} from './frames';

export type RoomState = 'idle' | 'connecting' | 'open' | 'reconnecting' | 'closed';

/** Why the room stopped for good. Reconnecting would not help. */
export type RoomFatal = 'replaced' | ErrorCode;

export interface RoomEvents extends Record<string, unknown> {
	state: RoomState;
	join: PeerInfo;
	leave: string;
	data: { from: string; payload: Bytes };
	gone: string;
	fatal: RoomFatal;
}

export interface RoomClientOptions {
	/** Base URL of the signaling server, e.g. wss://signal.example.com or /signal (same origin). */
	url: string;
	roomId: string;
	role: Role;
	/** Keep the same ID across page loads so the server treats a reload as a reconnect. */
	peerId?: string;
	/** Injected in tests. */
	WebSocket?: typeof WebSocket;
}

const BACKOFF_MS = [300, 1000, 2000, 4000, 8000];
const PING_MS = 20_000;

export function resolveSignalUrl(base: string, roomId: string, role: Role, peerId: string): string {
	let url: URL;
	if (/^wss?:\/\//.test(base)) {
		url = new URL(base);
	} else {
		url = new URL(base, location.href);
		url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
	}
	url.pathname = url.pathname.replace(/\/$/, '') + `/v1/rooms/${roomId}`;
	url.search = new URLSearchParams({ role, peer: peerId }).toString();
	return url.toString();
}

export class RoomClient extends Emitter<RoomEvents> {
	readonly peerId: string;
	readonly peers = new Map<string, PeerInfo>();
	state: RoomState = 'idle';

	#opts: RoomClientOptions;
	#ws: WebSocket | null = null;
	#attempt = 0;
	#retryTimer: ReturnType<typeof setTimeout> | undefined;
	#pingTimer: ReturnType<typeof setInterval> | undefined;
	#onOnline = () => {
		if (this.state === 'reconnecting') this.#reconnectNow();
	};

	constructor(opts: RoomClientOptions) {
		super();
		this.#opts = opts;
		this.peerId = opts.peerId ?? randomHex(8);
	}

	connect(): void {
		if (this.state !== 'idle') return;
		globalThis.addEventListener?.('online', this.#onOnline);
		this.#open();
	}

	/** Sends a sealed payload to one peer. Returns false if the socket is not open. */
	send(to: string, payload: Uint8Array): boolean {
		if (this.#ws?.readyState !== 1) return false;
		this.#ws.send(encodeFrame(to, payload));
		return true;
	}

	/** Bytes queued in the socket but not yet sent; used for backpressure on relayed data. */
	get bufferedAmount(): number {
		return this.#ws?.bufferedAmount ?? 0;
	}

	/** Test hook: close the socket as if the network dropped. The client reconnects. */
	dropSocket(): void {
		this.#ws?.close();
	}

	/**
	 * Host only: tells the server the session is over, then closes. The server
	 * closes every socket in the room and refuses new ones (fatal "ended").
	 */
	end(): void {
		if (this.#ws?.readyState === 1) this.#ws.send(END_FRAME);
		this.close();
	}

	close(): void {
		this.#setState('closed');
		this.#cleanup();
		globalThis.removeEventListener?.('online', this.#onOnline);
	}

	#open(): void {
		this.#setState(this.#attempt === 0 ? 'connecting' : 'reconnecting');
		const WS = this.#opts.WebSocket ?? WebSocket;
		const ws = new WS(
			resolveSignalUrl(this.#opts.url, this.#opts.roomId, this.#opts.role, this.peerId)
		);
		ws.binaryType = 'arraybuffer';
		this.#ws = ws;

		ws.onmessage = (ev: MessageEvent) => {
			if (typeof ev.data === 'string') {
				if (ev.data === 'pong') return;
				const notice = parseNotice(ev.data);
				if (notice) this.#onNotice(notice);
				return;
			}
			const { peerId, payload } = decodeFrame(new Uint8Array(ev.data as ArrayBuffer));
			this.emit('data', { from: peerId, payload });
		};
		ws.onclose = (ev: CloseEvent) => {
			if (this.#ws !== ws) return;
			this.#ws = null;
			clearInterval(this.#pingTimer);
			const lost = [...this.peers.keys()];
			this.peers.clear();
			for (const id of lost) this.emit('leave', id);
			const fatal = fatalFor(ev.code);
			if (fatal) {
				this.#setState('closed');
				this.emit('fatal', fatal);
				return;
			}
			if (this.state === 'closed') return;
			this.#scheduleRetry();
		};
	}

	#onNotice(n: NonNullable<ReturnType<typeof parseNotice>>): void {
		switch (n.t) {
			case 'welcome':
				this.#attempt = 0;
				this.#setState('open');
				clearInterval(this.#pingTimer);
				this.#pingTimer = setInterval(() => {
					if (this.#ws?.readyState === 1) this.#ws.send('ping');
				}, PING_MS);
				for (const p of n.peers) {
					this.peers.set(p.id, p);
					this.emit('join', p);
				}
				break;
			case 'join':
				this.peers.set(n.peer.id, n.peer);
				this.emit('join', n.peer);
				break;
			case 'leave':
				if (this.peers.delete(n.peer)) this.emit('leave', n.peer);
				break;
			case 'gone':
				this.emit('gone', n.peer);
				break;
			case 'error':
				// The server closes the socket right after; onclose reports it.
				break;
		}
	}

	#scheduleRetry(): void {
		const delay = BACKOFF_MS[Math.min(this.#attempt, BACKOFF_MS.length - 1)] ?? 8000;
		this.#attempt++;
		this.#setState('reconnecting');
		this.#retryTimer = setTimeout(() => this.#open(), delay);
	}

	#reconnectNow(): void {
		clearTimeout(this.#retryTimer);
		this.#open();
	}

	#cleanup(): void {
		clearTimeout(this.#retryTimer);
		clearInterval(this.#pingTimer);
		const ws = this.#ws;
		this.#ws = null;
		ws?.close(1000, 'bye');
	}

	#setState(s: RoomState): void {
		if (this.state === s) return;
		this.state = s;
		this.emit('state', s);
	}
}

function fatalFor(code: number): RoomFatal | null {
	switch (code) {
		case CloseCode.Replaced:
			return 'replaced';
		case CloseCode.RoomFull:
			return 'room-full';
		case CloseCode.BadRequest:
			return 'bad-request';
		case CloseCode.RoomLimit:
			return 'room-limit';
		case CloseCode.Expired:
			return 'expired';
		case CloseCode.Ended:
			return 'ended';
		default:
			return null;
	}
}
