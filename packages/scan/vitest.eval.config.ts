import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		include: ['src/**/*.eval.test.ts'],
		testTimeout: 30 * 60_000
	}
});
