import type { TestOptions } from '@pagedrop/pairing';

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
