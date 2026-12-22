/**
 * Spike: pair two browsers through the signaling server and send files over a
 * WebRTC data channel, timing every step. Used by /lab/transfer and the spike
 * tests. The production transfer (resume, previews, per-page state) is #6.
 */
import { PUBLIC_SIGNAL_URL } from '$app/env/public';
import {
	PeerLink,
	RoomClient,
	SecureRoom,
	deriveSession,
	isSignalMessage,
	randomHex,
	sha256Hex,
	type RoomState
} from '@pagedrop/pairing';

export interface LinkHandlers {
	onRoomState?: (s: RoomState) => void;
	onPeerState?: (s: RTCPeerConnectionState) => void;
	onChannel: (ch: RTCDataChannel, link: PeerLink) => void;
	onChannelClosed?: () => void;
	/** A new direct connection attempt started. */
	onLink?: (link: PeerLink) => void;
	onError?: (message: string) => void;
}

export interface LabSession {
	room: RoomClient;
	close: () => void;
}

const isHello = (m: unknown): m is { t: 'hello' } =>
	typeof m === 'object' && m !== null && (m as { t?: unknown }).t === 'hello';

/** PC side: waits for a phone to say hello, then offers a direct connection. */
export async function startHost(secret: string, h: LinkHandlers): Promise<LabSession> {
	const { roomId, key } = await deriveSession(secret);
	const room = new RoomClient({ url: PUBLIC_SIGNAL_URL, roomId, role: 'host' });
	const secure = new SecureRoom(room, key, 'host');
	let link: PeerLink | null = null;
	let phone: string | null = null;

	room.on('state', (s) => h.onRoomState?.(s));
	room.on('fatal', (f) => h.onError?.(`Signaling stopped: ${f}`));
	secure.on('rejected', () => h.onError?.('A message failed to decrypt and was dropped.'));
	secure.on('message', ({ from, msg }) => {
		if (isHello(msg)) {
			link?.close();
			phone = from;
			const l = new PeerLink({ role: 'host', send: (m) => void secure.send(from, m) });
			link = l;
			h.onLink?.(l);
			l.on('state', (s) => h.onPeerState?.(s));
			l.on('open', (ch) => h.onChannel(ch, l));
			l.on('close', () => h.onChannelClosed?.());
			l.start().catch((e: unknown) => h.onError?.(`Offer failed: ${String(e)}`));
		} else if (isSignalMessage(msg) && from === phone && link) {
			link.handle(msg).catch((e: unknown) => h.onError?.(`Signal failed: ${String(e)}`));
		}
	});
	room.connect();
	return {
		room,
		close: () => {
			link?.close();
			room.close();
		}
	};
}

/** Phone side: says hello to the PC and answers its offer. */
export async function startGuest(secret: string, h: LinkHandlers): Promise<LabSession> {
	const { roomId, key } = await deriveSession(secret);
	const room = new RoomClient({ url: PUBLIC_SIGNAL_URL, roomId, role: 'guest' });
	const secure = new SecureRoom(room, key, 'guest');
	let link: PeerLink | null = null;

	room.on('state', (s) => h.onRoomState?.(s));
	room.on('fatal', (f) => h.onError?.(`Signaling stopped: ${f}`));
	room.on('join', (p) => {
		if (p.role === 'host') void secure.send(p.id, { t: 'hello' });
	});
	secure.on('rejected', () => h.onError?.('A message failed to decrypt and was dropped.'));
	secure.on('message', ({ from, msg }) => {
		if (!isSignalMessage(msg)) return;
		if (msg.k === 'offer') {
			link?.close();
			const l = new PeerLink({ role: 'guest', send: (m) => void secure.send(from, m) });
			link = l;
			h.onLink?.(l);
			l.on('state', (s) => h.onPeerState?.(s));
			l.on('open', (ch) => h.onChannel(ch, l));
			l.on('close', () => h.onChannelClosed?.());
		}
		link?.handle(msg).catch((e: unknown) => h.onError?.(`Signal failed: ${String(e)}`));
	});
	room.connect();
	return {
		room,
		close: () => {
			link?.close();
			room.close();
		}
	};
}

// ---------------------------------------------------------------- file transfer (spike)

export interface SentFile {
	name: string;
	size: number;
	/** From first byte queued to the PC's checksum confirmation. */
	ms: number;
	ok: boolean;
}

export interface ReceivedFile {
	id: string;
	name: string;
	size: number;
	/** From the header arriving to the last byte arriving. */
	ms: number;
	ok: boolean;
}

type Header = { t: 'file'; id: string; name: string; size: number; sha256: string };
type Ack = { t: 'ack'; id: string; ok: boolean };

const HIGH_WATER = 4 * 1024 * 1024;
const LOW_WATER = 1024 * 1024;

function drained(ch: RTCDataChannel): Promise<void> {
	if (ch.bufferedAmount <= HIGH_WATER) return Promise.resolve();
	return new Promise((resolve, reject) => {
		const done = () => {
			ch.removeEventListener('bufferedamountlow', done);
			ch.removeEventListener('close', fail);
			resolve();
		};
		const fail = () => reject(new Error('Channel closed'));
		ch.addEventListener('bufferedamountlow', done);
		ch.addEventListener('close', fail, { once: true });
	});
}

/** Sends files one after another, waiting for the PC to confirm each checksum. */
export async function sendFiles(
	ch: RTCDataChannel,
	chunkSize: number,
	files: File[],
	onProgress: (fileIndex: number, sentBytes: number) => void
): Promise<SentFile[]> {
	ch.bufferedAmountLowThreshold = LOW_WATER;
	const acks = new Map<string, (ok: boolean) => void>();
	const onMessage = (ev: MessageEvent) => {
		if (typeof ev.data !== 'string') return;
		const m = JSON.parse(ev.data) as Ack;
		if (m.t === 'ack') acks.get(m.id)?.(m.ok);
	};
	ch.addEventListener('message', onMessage);
	const results: SentFile[] = [];
	try {
		for (const [i, file] of files.entries()) {
			const bytes = new Uint8Array(await file.arrayBuffer());
			const header: Header = {
				t: 'file',
				id: randomHex(8),
				name: file.name,
				size: bytes.length,
				sha256: await sha256Hex(bytes)
			};
			const acked = new Promise<boolean>((resolve) => acks.set(header.id, resolve));
			const t0 = performance.now();
			ch.send(JSON.stringify(header));
			for (let off = 0; off < bytes.length; off += chunkSize) {
				await drained(ch);
				ch.send(bytes.subarray(off, Math.min(off + chunkSize, bytes.length)));
				onProgress(i, Math.min(off + chunkSize, bytes.length));
			}
			const ok = await acked;
			results.push({ name: file.name, size: bytes.length, ms: performance.now() - t0, ok });
		}
	} finally {
		ch.removeEventListener('message', onMessage);
	}
	return results;
}

/** Receives files sent by `sendFiles`, verifies each checksum and confirms it. */
export function receiveFiles(
	ch: RTCDataChannel,
	onFile: (f: ReceivedFile, data: Blob) => void,
	onProgress?: (name: string, received: number, size: number) => void
): () => void {
	let current: { header: Header; parts: ArrayBuffer[]; received: number; t0: number } | null = null;
	const onMessage = (ev: MessageEvent) => {
		if (typeof ev.data === 'string') {
			const m = JSON.parse(ev.data) as Header;
			if (m.t === 'file') current = { header: m, parts: [], received: 0, t0: performance.now() };
			return;
		}
		if (!current) return;
		const buf = ev.data as ArrayBuffer;
		current.parts.push(buf);
		current.received += buf.byteLength;
		onProgress?.(current.header.name, current.received, current.header.size);
		if (current.received >= current.header.size) {
			const done = current;
			current = null;
			const ms = performance.now() - done.t0;
			const blob = new Blob(done.parts);
			void blob.arrayBuffer().then(async (ab) => {
				const ok =
					ab.byteLength === done.header.size && (await sha256Hex(ab)) === done.header.sha256;
				ch.send(JSON.stringify({ t: 'ack', id: done.header.id, ok } satisfies Ack));
				onFile(
					{ id: done.header.id, name: done.header.name, size: done.header.size, ms, ok },
					blob
				);
			});
		}
	};
	ch.addEventListener('message', onMessage);
	return () => ch.removeEventListener('message', onMessage);
}

/** Which kind of ICE path the connection ended up using: host (LAN), srflx (via NAT), relay. */
export async function selectedPath(pc: RTCPeerConnection): Promise<string> {
	const stats = await pc.getStats();
	let pairId: string | undefined;
	stats.forEach((s: { type: string; selectedCandidatePairId?: string }) => {
		if (s.type === 'transport' && s.selectedCandidatePairId) pairId = s.selectedCandidatePairId;
	});
	let pair: { localCandidateId?: string; remoteCandidateId?: string } | undefined;
	stats.forEach((s: { type: string; id: string; state?: string; nominated?: boolean }) => {
		if (s.type === 'candidate-pair' && (s.id === pairId || (!pairId && s.nominated)))
			pair = s as typeof pair;
	});
	if (!pair) return 'unknown';
	const local = stats.get(pair.localCandidateId ?? '') as { candidateType?: string } | undefined;
	const remote = stats.get(pair.remoteCandidateId ?? '') as { candidateType?: string } | undefined;
	return `${local?.candidateType ?? '?'} ↔ ${remote?.candidateType ?? '?'}`;
}
