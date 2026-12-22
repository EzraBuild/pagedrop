// Prints the transfer matrix as a Markdown table: node summarize.mjs results.json
import { existsSync, readFileSync } from 'node:fs';

const file = process.argv[2];
if (!file || !existsSync(file)) {
	console.log('No results file.');
	process.exit(0);
}
const rows = JSON.parse(readFileSync(file, 'utf8'));
const groups = new Map();
for (const r of rows) {
	const k = `${r.phone} → ${r.pc}`;
	if (!groups.has(k)) groups.set(k, []);
	groups.get(k).push(r);
}
const median = (xs) => {
	const s = xs.filter((x) => Number.isFinite(x)).sort((a, b) => a - b);
	return s.length ? s[s.length >> 1] : NaN;
};
console.log(
	'| Phone → PC | Runs OK | Connect (median) | Path | Chunk | 10 photos (median) | Throughput | Per photo (median) |'
);
console.log('|---|---|---|---|---|---|---|---|');
for (const [k, rs] of groups) {
	const ok = rs.filter((r) => r.ok);
	const total = median(ok.map((r) => r.totalMs));
	const bytes = median(ok.map((r) => r.totalBytes));
	const perFile = median(ok.flatMap((r) => r.perFileMs ?? []));
	const errors = rs
		.filter((r) => !r.ok)
		.map((r) => r.error ?? 'checksum')
		.join('; ');
	console.log(
		`| ${k} | ${ok.length}/${rs.length}${errors ? ` (${errors.slice(0, 80)})` : ''} | ${median(ok.map((r) => r.connectMs))} ms | ${ok[0]?.path ?? '–'} | ${ok[0]?.chunk ? ok[0].chunk / 1024 + ' KiB' : '–'} | ${total} ms | ${Number.isFinite(total) ? (bytes / 1e6 / (total / 1000)).toFixed(1) + ' MB/s' : '–'} | ${perFile} ms |`
	);
}
