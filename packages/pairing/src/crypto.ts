/**
 * Session crypto. The QR code carries a 128-bit secret in the URL fragment,
 * which browsers never send to a server. Both devices derive from it:
 * - the room ID the signaling server sees (it can't recover the secret), and
 * - an AES-GCM key that seals every message passing through the server.
 * Sealing the WebRTC offer and answer means the server can't swap the DTLS
 * fingerprints, so it can't sit in the middle of the direct connection either.
 */
import { type Bytes, concat, fromBase64Url, randomBytes, toBase64Url, toHex, utf8 } from './bytes';

export const SECRET_BYTES = 16;
const IV_BYTES = 12;
const SALT = utf8('pagedrop/v1');

/** Which way a message travels. Bound into each seal so a message can't be reflected back. */
export type Direction = 'host->guest' | 'guest->host';

export interface SessionKeys {
	roomId: string;
	key: CryptoKey;
}

export function createSecret(): string {
	return toBase64Url(randomBytes(SECRET_BYTES));
}

export function isValidSecret(secret: string): boolean {
	return /^[A-Za-z0-9_-]{22}$/.test(secret);
}

export async function deriveSession(secret: string): Promise<SessionKeys> {
	if (!isValidSecret(secret)) throw new Error('Invalid session secret');
	const raw = fromBase64Url(secret);
	const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, [
		'deriveBits',
		'deriveKey'
	]);
	const roomBits = await crypto.subtle.deriveBits(
		{ name: 'HKDF', hash: 'SHA-256', salt: SALT, info: utf8('room-id') },
		base,
		128
	);
	const key = await crypto.subtle.deriveKey(
		{ name: 'HKDF', hash: 'SHA-256', salt: SALT, info: utf8('aes-gcm-key') },
		base,
		{ name: 'AES-GCM', length: 256 },
		false,
		['encrypt', 'decrypt']
	);
	return { roomId: toHex(new Uint8Array(roomBits)), key };
}

/** Encrypts and authenticates. Output: 12-byte IV followed by ciphertext and tag. */
export async function seal(key: CryptoKey, direction: Direction, plaintext: Bytes): Promise<Bytes> {
	const iv = randomBytes(IV_BYTES);
	const ct = await crypto.subtle.encrypt(
		{ name: 'AES-GCM', iv, additionalData: utf8(direction) },
		key,
		plaintext
	);
	return concat(iv, new Uint8Array(ct));
}

/** Decrypts. Throws if the data was tampered with, sealed for the other direction, or used another key. */
export async function open(
	key: CryptoKey,
	direction: Direction,
	sealed: Uint8Array
): Promise<Bytes> {
	if (sealed.length < IV_BYTES + 16) throw new Error('Sealed message too short');
	const iv = sealed.slice(0, IV_BYTES);
	const ct = sealed.slice(IV_BYTES);
	const pt = await crypto.subtle.decrypt(
		{ name: 'AES-GCM', iv, additionalData: utf8(direction) },
		key,
		ct
	);
	return new Uint8Array(pt);
}

export async function sha256Hex(data: Bytes | ArrayBuffer): Promise<string> {
	return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', data)));
}
