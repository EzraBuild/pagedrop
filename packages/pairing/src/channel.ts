/**
 * Adapts an RTCDataChannel to the transfer protocol's Channel, with
 * backpressure: senders wait while more than 4 MiB is queued.
 */
import type { Bytes } from './bytes';
import { type Message, parseMessage, type Channel } from './transfer';

const HIGH_WATER = 4 * 1024 * 1024;
const LOW_WATER = 1024 * 1024;

export interface ChannelHandlers {
	onMessage: (msg: Message) => void;
	onChunk: (bytes: Bytes) => void;
}

export function dataChannel(
	ch: RTCDataChannel,
	maxMessageSize: number,
	handlers: ChannelHandlers
): Channel & { detach: () => void } {
	ch.binaryType = 'arraybuffer';
	ch.bufferedAmountLowThreshold = LOW_WATER;
	const onMessage = (ev: MessageEvent) => {
		if (typeof ev.data === 'string') {
			const msg = parseMessage(ev.data);
			if (msg) handlers.onMessage(msg);
		} else if (ev.data instanceof ArrayBuffer) {
			handlers.onChunk(new Uint8Array(ev.data));
		}
	};
	ch.addEventListener('message', onMessage);
	return {
		maxMessageSize,
		get bufferedAmount() {
			return ch.bufferedAmount;
		},
		send(data) {
			if (ch.readyState !== 'open') throw new Error('Channel closed');
			if (typeof data === 'string') ch.send(data);
			else ch.send(data);
		},
		drain() {
			if (ch.readyState !== 'open') return Promise.reject(new Error('Channel closed'));
			if (ch.bufferedAmount <= HIGH_WATER) return Promise.resolve();
			return new Promise<void>((resolve, reject) => {
				const done = () => {
					cleanup();
					resolve();
				};
				const fail = () => {
					cleanup();
					reject(new Error('Channel closed'));
				};
				const cleanup = () => {
					ch.removeEventListener('bufferedamountlow', done);
					ch.removeEventListener('close', fail);
				};
				ch.addEventListener('bufferedamountlow', done);
				ch.addEventListener('close', fail);
			});
		},
		detach() {
			ch.removeEventListener('message', onMessage);
		}
	};
}
