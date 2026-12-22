import { type Browser, type BrowserContext, chromium } from '@playwright/test';
import { launchOptions } from '../playwright.config';

/**
 * The PC side of a two-device test. In the WebKit project the PC runs in
 * Chromium: WebKit hides host addresses behind mDNS names, and CI runners
 * can't always resolve them between two WebKit contexts. iPhone Safari to
 * desktop Chrome is also the pairing people actually use.
 */
export async function pcContext(
	browser: Browser,
	browserName: string,
	baseURL: string | undefined
): Promise<{ context: BrowserContext; close: () => Promise<void> }> {
	if (browserName !== 'webkit') {
		const context = await browser.newContext();
		return { context, close: () => context.close() };
	}
	const pcBrowser = await chromium.launch(launchOptions.chromium);
	const context = await pcBrowser.newContext({ baseURL });
	return { context, close: () => pcBrowser.close() };
}
