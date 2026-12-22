import { describe, expect, it } from 'vitest';
import { concat, fromBase64Url, fromHex, randomBytes, toBase64Url, toHex } from './bytes';

describe('bytes', () => {
	it('round-trips base64url for every length', () => {
		for (let n = 0; n < 40; n++) {
			const b = randomBytes(n);
			const s = toBase64Url(b);
			expect(s).toMatch(/^[A-Za-z0-9_-]*$/);
			expect(fromBase64Url(s)).toEqual(b);
		}
	});

	it('rejects invalid base64url', () => {
		expect(() => fromBase64Url('ab+c')).toThrow();
		expect(() => fromBase64Url('abcde')).toThrow();
	});

	it('round-trips hex and rejects bad hex', () => {
		const b = randomBytes(16);
		expect(fromHex(toHex(b))).toEqual(b);
		expect(() => fromHex('abc')).toThrow();
		expect(() => fromHex('zz')).toThrow();
	});

	it('concatenates arrays', () => {
		expect([...concat([1, 2], new Uint8Array([3]), [])]).toEqual([1, 2, 3]);
	});
});
