import { describe, expect, it } from 'vitest';
import { originAllowed } from './origin';

describe('originAllowed', () => {
	it('allows listed origins only', () => {
		const list = 'https://pagedrop.app, http://localhost:4173';
		expect(originAllowed('https://pagedrop.app', list)).toBe(true);
		expect(originAllowed('http://localhost:4173', list)).toBe(true);
		expect(originAllowed('https://evil.example', list)).toBe(false);
		expect(originAllowed(null, list)).toBe(false);
	});

	it('allows everything with a wildcard', () => {
		expect(originAllowed('https://anything.example', '*')).toBe(true);
		expect(originAllowed(null, '*')).toBe(true);
	});
});
