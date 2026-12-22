import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		// Slow comparisons and real-photo runs live in *.eval.test.ts (pnpm eval).
		exclude: ['**/node_modules/**', '**/*.eval.test.ts'],
		expect: { requireAssertions: true }
	}
});
