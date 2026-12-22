import { describe, expect, it } from 'vitest';
import { utf8 } from './bytes';
import { createSecret, deriveSession, isValidSecret, open, seal } from './crypto';

describe('session crypto', () => {
	it('creates 22-character secrets', () => {
		const s = createSecret();
		expect(isValidSecret(s)).toBe(true);
		expect(createSecret()).not.toBe(s);
	});

	it('derives the same room for the same secret and a different one otherwise', async () => {
		const s = createSecret();
		const a = await deriveSession(s);
		const b = await deriveSession(s);
		const c = await deriveSession(createSecret());
		expect(a.roomId).toMatch(/^[0-9a-f]{32}$/);
		expect(a.roomId).toBe(b.roomId);
		expect(c.roomId).not.toBe(a.roomId);
	});

	it('rejects malformed secrets', async () => {
		await expect(deriveSession('short')).rejects.toThrow();
	});

	it('seals and opens between two devices with the same secret', async () => {
		const s = createSecret();
		const pc = await deriveSession(s);
		const phone = await deriveSession(s);
		const sealed = await seal(phone.key, 'guest->host', utf8('hello'));
		expect(new TextDecoder().decode(await open(pc.key, 'guest->host', sealed))).toBe('hello');
	});

	it('refuses reflected, tampered or foreign messages', async () => {
		const { key } = await deriveSession(createSecret());
		const other = await deriveSession(createSecret());
		const sealed = await seal(key, 'host->guest', utf8('offer'));
		await expect(open(key, 'guest->host', sealed)).rejects.toThrow();
		const tampered = sealed.slice();
		tampered[tampered.length - 1]! ^= 1;
		await expect(open(key, 'host->guest', tampered)).rejects.toThrow();
		await expect(open(other.key, 'host->guest', sealed)).rejects.toThrow();
	});
});
