import {
	type Browser,
	type BrowserContext,
	type Page,
	devices,
	expect,
	test
} from '@playwright/test';
import { pagePhoto } from './fixtures';
import { pcContext } from './helpers';

test.skip(
	({ browserName }) => browserName === 'firefox',
	"Playwright's Firefox gathers no ICE candidates in CI."
);

const SLOW = { timeout: 60_000 };
const PAGE_ID = /^[0-9a-f]{32}$/;
const cards = (pc: Page) => pc.getByTestId('pc-page');
const processed = (pc: Page) => pc.locator('[data-testid="pc-page"][data-processed="true"]');

/** Every key in the app's IndexedDB store, read straight from the browser. */
function idbKeys(page: Page): Promise<string[]> {
	return page.evaluate(
		() =>
			new Promise<string[]>((resolve, reject) => {
				const open = indexedDB.open('pagedrop');
				open.onerror = () => reject(open.error ?? new Error('open failed'));
				open.onsuccess = () => {
					const db = open.result;
					const req = db.transaction('kv', 'readonly').objectStore('kv').getAllKeys();
					req.onerror = () => reject(req.error ?? new Error('read failed'));
					req.onsuccess = () => {
						resolve(req.result.map(String));
						db.close();
					};
				};
			})
	);
}

/** Keys that hold page data: `pc:page:<id>` on the PC, `phone:<sid>:<id>` on the phone. */
const pcPageKeys = async (pc: Page) => (await idbKeys(pc)).filter((k) => k.startsWith('pc:page:'));
const phonePageKeys = async (phone: Page) =>
	(await idbKeys(phone)).filter(
		(k) => k.startsWith('phone:') && PAGE_ID.test(k.split(':')[2] ?? '')
	);

async function openPc(browser: Browser, browserName: string, baseURL: string | undefined) {
	const side = await pcContext(browser, browserName, baseURL);
	const pc = await side.context.newPage();
	await pc.goto('/app');
	await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
	const url = await pc.getByTestId('phone-url').inputValue();
	return { pc, url, close: side.close };
}

async function openPhone(ctx: BrowserContext, url: string) {
	const phone = await ctx.newPage();
	await phone.goto(url);
	await expect(phone.getByTestId('phone-status')).toContainText('Connected', { timeout: 20_000 });
	return phone;
}

async function setup(browser: Browser, browserName: string, baseURL: string | undefined, n = 2) {
	const { pc, url, close } = await openPc(browser, browserName, baseURL);
	const phoneCtx = await browser.newContext({ viewport: devices['Pixel 7'].viewport });
	const phone = await openPhone(phoneCtx, url);
	await phone
		.getByTestId('library-input')
		.setInputFiles([3, 6, 20].slice(0, n).map((i) => pagePhoto(i)));
	await expect(processed(pc)).toHaveCount(n, SLOW);
	await expect(phone.getByText('On your PC')).toHaveCount(n, SLOW);
	return { pc, phone, phoneCtx, close: () => Promise.all([close(), phoneCtx.close()]) };
}

test.describe('clearing pages', () => {
	test('export, clear all with undo, and both devices keep no page data', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const { pc, phone, close } = await setup(browser, browserName, baseURL);
		expect(await pcPageKeys(pc)).toHaveLength(2);
		expect(await phonePageKeys(phone)).toHaveLength(2);

		await pc.getByTestId('pdf-ocr').selectOption('off');
		const download = pc.waitForEvent('download');
		await pc.getByTestId('export-pdf').click();
		expect((await download).suggestedFilename()).toMatch(/\.pdf$/);

		await pc.getByTestId('clear-all').click();
		await expect(cards(pc)).toHaveCount(0);
		await expect(pc.getByText('No pages yet.')).toBeVisible();
		await expect(pc.getByRole('status').filter({ hasText: 'cleared' }).first()).toContainText(
			'All 2 pages cleared'
		);
		await pc.getByRole('button', { name: 'Undo' }).click();
		await expect(processed(pc)).toHaveCount(2);
		// Undo restores the pages here; the phone was never told to drop them.
		await expect(phone.getByTestId('page-count')).toHaveText('2 pages');

		await pc.getByTestId('clear-all').click();
		await expect(cards(pc)).toHaveCount(0);
		// After the undo window the clear is final, here and on the phone.
		await expect(pc.getByRole('button', { name: 'Undo' })).toHaveCount(0, { timeout: 15_000 });
		await expect(phone.getByTestId('page-count')).toHaveText('0 pages', { timeout: 15_000 });
		await expect.poll(() => pcPageKeys(pc)).toEqual([]);
		await expect.poll(() => phonePageKeys(phone)).toEqual([]);

		// Still empty after a refresh.
		await pc.reload();
		await expect(pc.getByText('No pages yet.')).toBeVisible();
		await close();
	});

	test('leaving during the undo window makes the clear final', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const { pc, phone, close } = await setup(browser, browserName, baseURL);
		await pc.getByTestId('clear-all').click();
		await expect(cards(pc)).toHaveCount(0);
		await pc.reload();
		await expect(pc.getByTestId('host-status')).toContainText('Connected', SLOW);
		await expect(pc.getByText('No pages yet.')).toBeVisible();
		expect(await pcPageKeys(pc)).toEqual([]);
		await expect(phone.getByTestId('page-count')).toHaveText('0 pages', { timeout: 15_000 });
		await expect.poll(() => phonePageKeys(phone)).toEqual([]);
		await close();
	});

	test('the phone deletes its photos when the PC ends the session', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const { pc, phone, close } = await setup(browser, browserName, baseURL);
		await pc.getByRole('button', { name: 'Disconnect phone' }).click();
		await expect(phone.getByTestId('phone-status')).toContainText('Your PC ended this session.');
		await expect(phone.getByTestId('phone-cleared')).toHaveText(
			'Your photos were removed from this phone.'
		);
		await expect.poll(() => idbKeys(phone)).toEqual([]);
		// The PC keeps its pages: they belong to the document, not to the session.
		await expect(processed(pc)).toHaveCount(2);
		await close();
	});

	test('the phone learns the session ended even when it missed the goodbye', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const { pc, url, close } = await openPc(browser, browserName, baseURL);
		const phoneCtx = await browser.newContext({ viewport: devices['Pixel 7'].viewport });
		await phoneCtx.addInitScript(() => {
			try {
				localStorage.setItem('pagedrop:debug', '1');
			} catch {
				// about:blank has no storage
			}
		});
		const phonePage = await phoneCtx.newPage();
		// The phone's socket to the room server goes through here, so the test can keep it out.
		let offline = false;
		await phonePage.routeWebSocket(/\/signal/, (ws) => {
			if (offline) void ws.close();
			else ws.connectToServer();
		});
		await phonePage.goto(url);
		await expect(phonePage.getByTestId('phone-status')).toContainText('Connected', {
			timeout: 20_000
		});
		await phonePage.getByTestId('library-input').setInputFiles([pagePhoto(3)]);
		await expect(processed(pc)).toHaveCount(1, SLOW);
		await expect(phonePage.getByText('On your PC')).toHaveCount(1, SLOW);

		// The phone loses the room server (the direct link stays up), so the PC's goodbye can't reach it.
		offline = true;
		await phonePage.evaluate(() =>
			(window as unknown as { __pagedrop: { dropSignal: () => void } }).__pagedrop.dropSignal()
		);
		await pc.getByRole('button', { name: 'Disconnect phone' }).click();
		await expect(pc.getByTestId('host-status')).toHaveText('Waiting for your phone');
		await expect(phonePage.getByTestId('phone-status')).not.toContainText('ended');

		// Back online: the room tells it the PC ended the session.
		offline = false;
		await expect(phonePage.getByTestId('phone-status')).toContainText(
			'Your PC ended this session.',
			{ timeout: 20_000 }
		);
		await expect(phonePage.getByTestId('phone-cleared')).toHaveText(
			'Your photos were removed from this phone.'
		);
		await expect.poll(() => phonePageKeys(phonePage)).toEqual([]);
		await Promise.all([close(), phoneCtx.close()]);
	});

	test('a new session sweeps photos no PC can ask for, and keeps the rest', async ({
		browser,
		browserName,
		baseURL
	}) => {
		const a = await setup(browser, browserName, baseURL, 1);
		const sidA = await sessionSid(a.phone);
		// Left behind by other sessions: one whose room closed long ago, one recent with an unsent page.
		await plant(a.phone, 'deadbeef', Date.now() - 7 * 60 * 60 * 1000, 1);
		await plant(a.phone, 'cafef00d', Date.now(), 1);

		// A second session on the same phone, while the first tab is still open.
		const b = await openPc(browser, browserName, baseURL);
		const phoneB = await openPhone(a.phoneCtx, b.url);
		const sessions = async () =>
			[...new Set((await idbKeys(phoneB)).map((k) => k.split(':')[1]))].sort();
		await expect.poll(sessions).toEqual(['cafef00d', sidA, await sessionSid(phoneB)].sort());

		// Once the first tab is closed, its pages (all on the PC already) go too.
		await a.phone.close();
		await phoneB.reload();
		await expect(phoneB.getByTestId('phone-status')).toContainText('Connected', {
			timeout: 20_000
		});
		await expect.poll(sessions).toEqual(['cafef00d', await sessionSid(phoneB)].sort());
		await Promise.all([a.close(), b.close()]);
	});
});

/** The session's storage id: the first 8 characters of the secret this tab keeps. */
function sessionSid(phone: Page): Promise<string> {
	return phone.evaluate(() => (sessionStorage.getItem('pagedrop:secret') ?? '').slice(0, 8));
}

/** Writes a fake session's page into the phone's storage, as an older session would have. */
function plant(phone: Page, sid: string, seen: number, unsent: number): Promise<void> {
	return phone.evaluate(
		({ sid, seen, unsent }) =>
			new Promise<void>((resolve, reject) => {
				const open = indexedDB.open('pagedrop');
				open.onerror = () => reject(open.error ?? new Error('open failed'));
				open.onsuccess = () => {
					const db = open.result;
					const tx = db.transaction('kv', 'readwrite');
					const s = tx.objectStore('kv');
					const id = 'a'.repeat(32);
					s.put({ seen, unsent }, `phone:${sid}:info`);
					s.put([id], `phone:${sid}:index`);
					s.put({ id, delivered: unsent === 0 }, `phone:${sid}:${id}`);
					tx.oncomplete = () => {
						db.close();
						resolve();
					};
					tx.onerror = () => reject(tx.error ?? new Error('write failed'));
				};
			}),
		{ sid, seen, unsent }
	);
}
