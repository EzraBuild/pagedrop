/**
 * Spike #2: pairing and transfer across browser engines on one machine.
 * Run with `pnpm test:spike`. Not part of CI: it moves about 1 GB in total.
 *
 * Phone engines: WebKit with iPhone emulation, Chromium with Android emulation.
 * PC engines: Chromium (Chrome and Edge) and Firefox.
 * Each pair sends ten photo-sized files (3.5 to 5 MB, like 12 MP JPEGs), three runs.
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { randomBytes } from 'node:crypto';
import { join } from 'node:path';
import {
	type Browser,
	type BrowserType,
	chromium,
	devices,
	expect,
	firefox,
	test,
	webkit
} from '@playwright/test';
import { launchOptions } from '../../playwright.config';

const RUNS = 3;
const FILES = 10;
const OUT = join(import.meta.dirname, '../../.eval-out');

type Engine = 'chromium' | 'firefox' | 'webkit';
const engines: Record<Engine, BrowserType> = { chromium, firefox, webkit };

const phones = [
	{ name: 'iPhone (WebKit)', engine: 'webkit' as const, device: devices['iPhone 15'] },
	{ name: 'Android (Chromium)', engine: 'chromium' as const, device: devices['Pixel 7'] }
];
const pcs = [
	{ name: 'Chrome/Edge (Chromium)', engine: 'chromium' as const },
	{ name: 'Firefox', engine: 'firefox' as const }
];

interface RunResult {
	phone: string;
	pc: string;
	run: number;
	ok: boolean;
	error?: string;
	connectMs?: number;
	path?: string;
	chunk?: number;
	totalMs?: number;
	totalBytes?: number;
	perFileMs?: number[];
}

function photoFiles(dir: string): string[] {
	mkdirSync(dir, { recursive: true });
	return Array.from({ length: FILES }, (_, i) => {
		const p = join(dir, `photo-${i + 1}.jpg`);
		writeFileSync(p, randomBytes(3_500_000 + Math.floor(Math.random() * 1_500_000)));
		return p;
	});
}

test.describe.configure({ mode: 'serial' });

test('transfer matrix', async ({ baseURL }) => {
	test.setTimeout(20 * 60_000);
	const files = photoFiles(join(OUT, 'photos'));
	const results: RunResult[] = [];
	const open = new Map<Engine, Browser>();
	const browserFor = async (e: Engine) => {
		let b = open.get(e);
		if (!b) open.set(e, (b = await engines[e].launch(launchOptions[e])));
		return b;
	};

	for (const phoneSpec of phones) {
		for (const pcSpec of pcs) {
			for (let run = 1; run <= RUNS; run++) {
				const r: RunResult = { phone: phoneSpec.name, pc: pcSpec.name, run, ok: false };
				const pcCtx = await (await browserFor(pcSpec.engine)).newContext({ baseURL });
				const { defaultBrowserType: _d, ...device } = phoneSpec.device;
				const phoneCtx = await (
					await browserFor(phoneSpec.engine)
				).newContext({
					...device,
					baseURL
				});
				try {
					const pc = await pcCtx.newPage();
					await pc.goto('/lab/transfer');
					await expect(pc.getByTestId('room-state')).toHaveText('open');
					const url = (await pc.getByTestId('phone-url').textContent())!;
					const phone = await phoneCtx.newPage();
					await phone.goto(url);
					await expect(phone.getByTestId('connected')).toBeVisible({ timeout: 30_000 });
					await phone.getByTestId('files').setInputFiles(files);
					await expect(phone.getByTestId('total')).toBeVisible({ timeout: 120_000 });
					const lab = await phone.evaluate(
						() =>
							(
								window as unknown as {
									__lab: {
										connectMs: number;
										path: string;
										chunk: number;
										totalMs: number;
										sent: { size: number; ms: number; ok: boolean }[];
									};
								}
							).__lab
					);
					r.ok = lab.sent.length === FILES && lab.sent.every((f) => f.ok);
					r.connectMs = Math.round(lab.connectMs);
					r.path = lab.path;
					r.chunk = lab.chunk;
					r.totalMs = Math.round(lab.totalMs);
					r.totalBytes = lab.sent.reduce((n, f) => n + f.size, 0);
					r.perFileMs = lab.sent.map((f) => Math.round(f.ms));
				} catch (err) {
					r.error = String(err).split('\n')[0];
				} finally {
					await pcCtx.close();
					await phoneCtx.close();
				}
				results.push(r);
				console.log(JSON.stringify(r));
			}
		}
	}
	for (const b of open.values()) await b.close();
	writeFileSync(join(OUT, 'transfer-matrix.json'), JSON.stringify(results, null, '\t'));
	expect(results.length).toBe(phones.length * pcs.length * RUNS);
});
