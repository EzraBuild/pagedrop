import type { TestOptions } from '@pagedrop/pairing';

/** True when browser tests turned on the test hooks (localStorage pagedrop:debug = 1). */
export function debugOn(): boolean {
	try {
		return localStorage.getItem('pagedrop:debug') === '1';
	} catch {
		return false;
	}
}

/**
 * Test-only switches, read only when localStorage has pagedrop:debug = 1.
 * pagedrop:no-direct = 1 makes the direct link fail, to test the relay.
 */
export function testOptions(): TestOptions | undefined {
	try {
		if (localStorage.getItem('pagedrop:debug') !== '1') return undefined;
		return { noDirect: localStorage.getItem('pagedrop:no-direct') === '1' };
	} catch {
		return undefined;
	}
}
