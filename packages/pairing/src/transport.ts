/**
 * What carries the transfer protocol between phone and PC: the direct WebRTC
 * link, or the relay through the signaling server.
 *
 * The relay is only used when the person chooses it after the direct link
 * failed. Every relayed message is sealed with the session key, which comes
 * from the QR code's URL fragment and never reaches the server, so the server
 * forwards bytes it can't read and stores none of them.
 */
import type { Bytes } from './bytes';
import { type ChannelHandlers, dataChannel } from './channel';
import type { PeerLink } from './peer';
import type { SecureRoom } from './secure';
import { type Channel, parseMessage } from './transfer';

export type Via = 'direct' | 'relay';

export interface Transport {
	readonly via: Via;
	readonly closed: boolean;
	/** Starts carrying the transfer protocol. Call once. */
	connect(handlers: ChannelHandlers): Channel;
	/** Runs `cb` once when the transport stops; at once if it already has. */
	onClose(cb: () => void): void;
}

abstract class BaseTransport {
	#closed = false;
	#onClose: (() => void)[] = [];

	get closed(): boolean {
		return this.#closed;
	}

	onClose(cb: () => void): void {
		if (this.#closed) cb();
		else this.#onClose.push(cb);
	}

	protected end(): void {
		if (this.#closed) return;
		this.#closed = true;
		for (const cb of this.#onClose.splice(0)) cb();
	}
}

export class DirectTransport extends BaseTransport implements Transport {
	readonly via = 'direct';
	readonly #link: PeerLink;
	readonly #ch: RTCDataChannel;
	#detach: (() => void) | null = null;

	constructor(link: PeerLink, ch: RTCDataChannel) {
		super();
		this.#link = link;
		this.#ch = ch;
		if (ch.readyState === 'closing' || ch.readyState === 'closed') this.end();
		else ch.addEventListener('close', () => this.end(), { once: true });
	}

	connect(handlers: ChannelHandlers): Channel {
		const channel = dataChannel(this.#ch, this.#link.maxMessageSize, handlers);
		this.#detach = channel.detach;
		return channel;
	}

	protected override end(): void {
		this.#detach?.();
		super.end();
	}
}

/** A transfer-protocol text message through the room. */
export type RelayText = { t: 'x'; d: string };

export const isRelayText = (m: unknown): m is RelayText =>
	typeof m === 'object' &&
	m !== null &&
	(m as RelayText).t === 'x' &&
	typeof (m as RelayText).d === 'string';

/** Largest chunk through the relay: well under the server's 256 KiB frame cap after sealing. */
export const RELAY_MAX_MESSAGE = 128 * 1024;
const HIGH_WATER = 2 * 1024 * 1024;
const LOW_WATER = 512 * 1024;
const POLL_MS = 20;

export class RelayTransport extends BaseTransport implements Transport {
	readonly via = 'relay';
	readonly #secure: SecureRoom;
	readonly #peer: string;
	#handlers: ChannelHandlers | null = null;
	/** Bytes handed to send() but not yet sealed and queued on the socket. */
	#pending = 0;
	/** Sealing is async; this keeps messages in the order they were sent. */
	#chain: Promise<void> = Promise.resolve();

	constructor(secure: SecureRoom, peer: string) {
		super();
		this.#secure = secure;
		this.#peer = peer;
	}

	/** The session routes the peer's relayed messages here. */
	receiveText(text: string): void {
		if (this.closed) return;
		const msg = parseMessage(text);
		if (msg) this.#handlers?.onMessage(msg);
	}

	receiveBytes(bytes: Bytes): void {
		if (!this.closed) this.#handlers?.onChunk(bytes);
	}

	/** Called by the session: the peer left, the socket dropped, or the direct link took over. */
	stop(): void {
		this.end();
	}

	connect(handlers: ChannelHandlers): Channel {
		this.#handlers = handlers;
		const buffered = () => this.#buffered();
		return {
			maxMessageSize: RELAY_MAX_MESSAGE,
			get bufferedAmount() {
				return buffered();
			},
			send: (data) => this.#send(data),
			drain: () => this.#drain()
		};
	}

	#buffered(): number {
		return this.#pending + this.#secure.room.bufferedAmount;
	}

	#send(data: string | Bytes): void {
		if (this.closed) throw new Error('Channel closed');
		const size = typeof data === 'string' ? data.length : data.byteLength;
		this.#pending += size;
		this.#chain = this.#chain.then(async () => {
			try {
				if (this.closed) return;
				const sent =
					typeof data === 'string'
						? await this.#secure.send(this.#peer, { t: 'x', d: data } satisfies RelayText)
						: await this.#secure.sendBytes(this.#peer, data);
				// The socket is down: the session reconnects and starts a new transport.
				if (!sent) this.end();
			} catch {
				this.end();
			} finally {
				this.#pending -= size;
			}
		});
	}

	#drain(): Promise<void> {
		if (this.closed) return Promise.reject(new Error('Channel closed'));
		if (this.#buffered() <= HIGH_WATER) return Promise.resolve();
		// WebSockets have no "buffer low" event, so check on a short timer.
		return new Promise((resolve, reject) => {
			const check = () => {
				if (this.closed) reject(new Error('Channel closed'));
				else if (this.#buffered() <= LOW_WATER) resolve();
				else setTimeout(check, POLL_MS);
			};
			setTimeout(check, POLL_MS);
		});
	}
}
