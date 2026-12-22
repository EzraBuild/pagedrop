import { defineConfig, devices } from '@playwright/test';

const PORT = 4173;
const SIGNAL_PORT = 8787;

/**
 * Test browsers expose real LAN addresses instead of mDNS names in ICE
 * candidates, so direct connections between different engines on one machine
 * don't depend on mDNS resolution. Real phones use mDNS; that path is covered
 * by the real-device runs in docs/spikes/01-transfer.md.
 */
export const launchOptions = {
	chromium: { args: ['--disable-features=WebRtcHideLocalIpsWithMdns'] },
	firefox: { firefoxUserPrefs: { 'media.peerconnection.ice.obfuscate_host_addresses': false } },
	webkit: {}
};

export default defineConfig({
	testDir: 'e2e',
	testMatch: '**/*.e2e.ts',
	fullyParallel: true,
	forbidOnly: !!process.env.CI,
	retries: process.env.CI ? 1 : 0,
	reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
	use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
	webServer: [
		{
			command: 'pnpm --filter @pagedrop/signal dev',
			url: `http://127.0.0.1:${SIGNAL_PORT}/health`,
			reuseExistingServer: !process.env.CI,
			timeout: 120_000,
			env: { WRANGLER_SEND_METRICS: 'false' }
		},
		{
			command: `pnpm build && pnpm preview --port ${PORT} --strictPort`,
			port: PORT,
			reuseExistingServer: !process.env.CI,
			timeout: 120_000
		}
	],
	projects: [
		{
			name: 'chromium',
			use: { ...devices['Desktop Chrome'], launchOptions: launchOptions.chromium }
		},
		{
			name: 'firefox',
			use: { ...devices['Desktop Firefox'], launchOptions: launchOptions.firefox }
		},
		{ name: 'webkit', use: { ...devices['Desktop Safari'], launchOptions: launchOptions.webkit } },
		// Heavy measurement runs (pnpm test:spike); not part of CI.
		{ name: 'spike', testMatch: '**/*.spike.ts' }
	]
});
