// Copies the OCR engine and its language data into static/vendor/tesseract so
// the app serves them itself: no CDN requests, and they can be cached offline.
// Runs before dev and build. The output is build output (git-ignored).
import { cpSync, existsSync, mkdirSync, readdirSync, statSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(join(here, '../package.json'));
const out = join(here, '../static/vendor/tesseract');

const pkgDir = (name) => dirname(require.resolve(`${name}/package.json`));
const tesseract = pkgDir('tesseract.js');
// tesseract.js-core is a dependency of tesseract.js; resolve it from there.
const core = dirname(
	createRequire(join(tesseract, 'package.json')).resolve('tesseract.js-core/package.json')
);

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
console.log(`vendor-ocr: copied ${(bytes / 1e6).toFixed(1)} MB to static/vendor/tesseract`);
