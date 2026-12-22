import { describe, expect, it } from 'vitest';
import { decodeFrame, encodeFrame, parseNotice } from './frames';

describe('frames', () => {
	it('encodes and decodes a frame', () => {
		const f = encodeFrame('0123456789abcdef', new Uint8Array([9, 8, 7]));
		expect(f.length).toBe(11);
		const d = decodeFrame(f);
		expect(d.peerId).toBe('0123456789abcdef');
		expect([...d.payload]).toEqual([9, 8, 7]);
	});

	it('rejects bad peer IDs and short frames', () => {
		expect(() => encodeFrame('nope', new Uint8Array())).toThrow();
		expect(() => decodeFrame(new Uint8Array(3))).toThrow();
	});

	it('parses valid notices and drops malformed ones', () => {
		expect(
			parseNotice(
				'{"t":"welcome","you":"0123456789abcdef","peers":[{"id":"fedcba9876543210","role":"host"}]}'
			)
		).toEqual({
			t: 'welcome',
			you: '0123456789abcdef',
			peers: [{ id: 'fedcba9876543210', role: 'host' }]
		});
		expect(parseNotice('{"t":"leave","peer":"0123456789abcdef"}')).toEqual({
			t: 'leave',
			peer: '0123456789abcdef'
		});
		expect(parseNotice('{"t":"join","peer":{"id":"x","role":"host"}}')).toBeNull();
		expect(
			parseNotice(
				'{"t":"welcome","you":"0123456789abcdef","peers":[{"id":"fedcba9876543210","role":"admin"}]}'
			)
		).toBeNull();
		expect(parseNotice('not json')).toBeNull();
		expect(parseNotice('{"t":"other"}')).toBeNull();
	});
});
