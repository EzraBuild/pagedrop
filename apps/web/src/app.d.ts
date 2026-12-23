// See https://svelte.dev/docs/kit/types#app.d.ts
// for information about these interfaces
declare global {
	/** Where the OCR engine is served from, e.g. /vendor/ocr-7.0.0-1.0.0-1.0.0 (set in vite.config.ts). */
	const __OCR_BASE__: string;

	namespace App {
		// interface Error {}
		// interface Locals {}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
