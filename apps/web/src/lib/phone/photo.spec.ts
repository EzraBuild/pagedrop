import { describe, expect, it } from 'vitest';
import { MAX_PIXELS, MAX_SIDE, canSendUntouched, fitWithin } from './photo';

describe('fitWithin', () => {
	it('keeps images that already fit', () => {
		expect(fitWithin(4032, 3024, MAX_PIXELS, MAX_SIDE)).toEqual({ width: 4032, height: 3024 });
	});

	it('scales a 24 MP photo under the iOS canvas limit, keeping the shape', () => {
		const r = fitWithin(5712, 4284, MAX_PIXELS, MAX_SIDE);
		expect(r.width * r.height).toBeLessThanOrEqual(MAX_PIXELS);
		expect(r.width / r.height).toBeCloseTo(5712 / 4284, 2);
	});

	it('caps the long side of a long receipt', () => {
		const r = fitWithin(1200, 9000, MAX_PIXELS, MAX_SIDE);
		expect(r.height).toBe(MAX_SIDE);
		expect(r.width).toBe(800);
	});

	it('makes previews no longer than 1024 px', () => {
		expect(fitWithin(4032, 3024, Infinity, 1024)).toEqual({ width: 1024, height: 768 });
	});
});

describe('canSendUntouched', () => {
	it('sends normal JPEGs as they are', () => {
		expect(canSendUntouched('image/jpeg', 3_500_000, 4032, 3024)).toBe(true);
	});

	it('re-encodes HEIC, PNG, huge files and huge images', () => {
		expect(canSendUntouched('image/heic', 2_000_000, 4032, 3024)).toBe(false);
		expect(canSendUntouched('image/png', 2_000_000, 2000, 1500)).toBe(false);
		expect(canSendUntouched('image/jpeg', 30_000_000, 4032, 3024)).toBe(false);
		expect(canSendUntouched('image/jpeg', 9_000_000, 8064, 6048)).toBe(false);
	});
});
