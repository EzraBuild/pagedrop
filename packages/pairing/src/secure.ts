/**
 * End-to-end encrypted messages over a room. The server only ever sees sealed
 * bytes. A payload is either a JSON message or raw bytes (used by the relay).
 */
import { type Bytes, concat, fromUtf8, utf8 } from './bytes';
import { type Direction, open, seal } from './crypto';
import { Emitter } from './emitter';
import type { Role } from './frames';
import type { RoomClient } from './room';

const KIND_JSON = 1;
const KIND_BYTES = 2;

export interface SecureEvents extends Record<string, unknown> {
	message: { from: string; msg: unknown };
	bytes: { from: string; bytes: Bytes };
	/** A payload failed to decrypt: wrong key, tampering, or a reflected message. */
	rejected: { from: string };
}

export class SecureRoom extends Emitter<SecureEvents> {
	readonly room: RoomClient;
	#key: CryptoKey;
	#out: Direction;
	#in: Direction;
	// Decryption is async; keep each sender's messages in order.
	#queues = new Map<string, Promise<void>>();

	constructor(room: RoomClient, key: CryptoKey, role: Role) {
		super();
		this.room = room;
		this.#key = key;
		this.#out = role === 'host' ? 'host->guest' : 'guest->host';
		this.#in = role === 'host' ? 'guest->host' : 'host->guest';
		room.on('data', ({ from, payload }) => {
			const prev = this.#queues.get(from) ?? Promise.resolve();
			const next = prev.then(() => this.#receive(from, payload));
			this.#queues.set(from, next);
		});
	}

	async send(to: string, msg: unknown): Promise<boolean> {
		const sealed = await seal(this.#key, this.#out, concat([KIND_JSON], utf8(JSON.stringify(msg))));
		return this.room.send(to, sealed);
	}

	async sendBytes(to: string, bytes: Uint8Array): Promise<boolean> {
		const sealed = await seal(this.#key, this.#out, concat([KIND_BYTES], bytes));
		return this.room.send(to, sealed);
	}

	async #receive(from: string, payload: Bytes): Promise<void> {
		let plain: Bytes;
		try {
			plain = await open(this.#key, this.#in, payload);
		} catch {
			this.emit('rejected', { from });
			return;
		}
		const kind = plain[0];
		const body = plain.slice(1);
		if (kind === KIND_JSON) {
			let msg: unknown;
			try {
				msg = JSON.parse(fromUtf8(body));
			} catch {
				this.emit('rejected', { from });
				return;
			}
			this.emit('message', { from, msg });
		} else if (kind === KIND_BYTES) {
			this.emit('bytes', { from, bytes: body });
		} else {
			this.emit('rejected', { from });
		}
	}
}
