import { describe, expect, it } from 'vitest';
import { formatBytes } from './format';

describe('formatBytes', () => {
	it('formats bytes, kilobytes and megabytes', () => {
		expect(formatBytes(0)).toBe('0 B');
		expect(formatBytes(999)).toBe('999 B');
		expect(formatBytes(1500)).toBe('1.5 KB');
		expect(formatBytes(3_400_000)).toBe('3.4 MB');
		expect(formatBytes(250_000_000)).toBe('250 MB');
	});

	it('handles bad input without throwing', () => {
		expect(formatBytes(-1)).toBe('–');
		expect(formatBytes(Number.NaN)).toBe('–');
	});
});
