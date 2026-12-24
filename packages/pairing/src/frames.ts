/**
 * Wire format between clients and the signaling server.
 *
 * Binary frames carry opaque (already sealed) payloads: the first 8 bytes are a
 * peer ID. Client to server: the destination. Server to client: the sender.
 * Text frames carry server notices as JSON; clients only send "ping", and the
 * host sends END_FRAME when it ends the session.
 */
import { type Bytes, concat, fromHex, toHex } from './bytes';

export type Role = 'host' | 'guest';

export interface PeerInfo {
	id: string;
	role: Role;
}

export type ServerNotice =
	| { t: 'welcome'; you: string; peers: PeerInfo[] }
	| { t: 'join'; peer: PeerInfo }
	| { t: 'leave'; peer: string }
	| { t: 'gone'; peer: string }
	| { t: 'error'; code: ErrorCode };

export type ErrorCode = 'room-full' | 'bad-request' | 'room-limit' | 'expired' | 'ended';

/** WebSocket close codes used by the server (4000-4999 is the app range). */
export const CloseCode = {
	Replaced: 4001,
	RoomFull: 4003,
	BadRequest: 4004,
	RoomLimit: 4008,
	Expired: 4010,
	/** The PC ended the session: the room refuses everyone from now on. */
	Ended: 4011
} as const;

/** Text frame from the host: the session is over. */
export const END_FRAME = 'end';

/**
 * A room closes this long after it was created, and stays closed. The phone
 * also uses it: pages kept for a session older than this can never be sent.
 */
export const ROOM_LIFETIME_MS = 6 * 60 * 60 * 1000;

export const PEER_ID_BYTES = 8;
export const MAX_FRAME_BYTES = 256 * 1024;

export const isPeerId = (s: unknown): s is string =>
	typeof s === 'string' && /^[0-9a-f]{16}$/.test(s);
export const isRoomId = (s: unknown): s is string =>
	typeof s === 'string' && /^[0-9a-f]{32}$/.test(s);
export const isRole = (s: unknown): s is Role => s === 'host' || s === 'guest';

export function encodeFrame(peerId: string, payload: Uint8Array): Bytes {
	if (!isPeerId(peerId)) throw new Error('Invalid peer ID');
	return concat(fromHex(peerId), payload);
}

export function decodeFrame(frame: Uint8Array): { peerId: string; payload: Bytes } {
	if (frame.length < PEER_ID_BYTES) throw new Error('Frame too short');
	return {
		peerId: toHex(frame.subarray(0, PEER_ID_BYTES)),
		payload: frame.slice(PEER_ID_BYTES)
	};
}

/** Parses a server notice, returning null for anything malformed. */
export function parseNotice(text: string): ServerNotice | null {
	let v: unknown;
	try {
		v = JSON.parse(text);
	} catch {
		return null;
	}
	if (typeof v !== 'object' || v === null) return null;
	const m = v as Record<string, unknown>;
	const isPeerInfo = (p: unknown): p is PeerInfo =>
		typeof p === 'object' &&
		p !== null &&
		isPeerId((p as PeerInfo).id) &&
		isRole((p as PeerInfo).role);
	switch (m.t) {
		case 'welcome':
			return isPeerId(m.you) && Array.isArray(m.peers) && m.peers.every(isPeerInfo)
				? { t: 'welcome', you: m.you, peers: m.peers }
				: null;
		case 'join':
			return isPeerInfo(m.peer) ? { t: 'join', peer: m.peer } : null;
		case 'leave':
		case 'gone':
			return isPeerId(m.peer) ? { t: m.t, peer: m.peer } : null;
		case 'error':
			return typeof m.code === 'string' ? { t: 'error', code: m.code as ErrorCode } : null;
		default:
			return null;
	}
}
