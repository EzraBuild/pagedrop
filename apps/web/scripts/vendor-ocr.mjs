// Copies the OCR engine and its language data into static/vendor/ocr-<versions> so
// the app serves them itself: no CDN requests, and they can be cached offline.
// The folder name matches __OCR_BASE__ in vite.config.ts.
// Runs before dev and build. The output is build output (git-ignored).
import {
	cpSync,
	existsSync,
	mkdirSync,
	readFileSync,
	readdirSync,
	rmSync,
	statSync
} from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '../package.json'));

const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`));
const tesseract = pkgDir('tesseract.js');
// tesseract.js-core is a dependency of tesseract.js; resolve it from there.
const core = dirname(
	createRequire(join(tesseract, 'package.json')).resolve('tesseract.js-core/package.json')
);

const version = (name) =>
	JSON.parse(readFileSync(join(pkgDir(name), 'package.json'), 'utf8')).version;
const ocrVersion = ['tesseract.js', '@tesseract.js-data/eng', '@tesseract.js-data/amh']
	.map(version)
	.join('-');
const vendor = join(here, '../static/vendor');
const out = join(vendor, `ocr-${ocrVersion}`);
// Start clean so an old version's files are never served.
rmSync(vendor, { recursive: true, force: true });

mkdirSync(join(out, 'core'), { recursive: true });
mkdirSync(join(out, 'lang'), { recursive: true });

let bytes = 0;
const copy = (from, to) => {
	cpSync(from, to);
	bytes += statSync(to).size;
};

copy(join(tesseract, 'dist/worker.min.js'), join(out, 'worker.min.js'));
// Every build variant: the worker picks one by the browser's SIMD support.
for (const f of readdirSync(core)) {
	if (f.endsWith('.wasm.js')) copy(join(core, f), join(out, 'core', f));
}
for (const lang of ['eng', 'amh']) {
	const src = join(
		pkgDir(`@tesseract.js-data/${lang}`),
		'4.0.0_best_int',
		`${lang}.traineddata.gz`
	);
	if (!existsSync(src)) throw new Error(`Missing OCR data for ${lang}: ${src}`);
	copy(src, join(out, 'lang', `${lang}.traineddata.gz`));
}
console.log(`vendor-ocr: copied ${(bytes / 1e6).toFixed(1)} MB to static/vendor/ocr-${ocrVersion}`);
