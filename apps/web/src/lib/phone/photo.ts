/**
 * Turns a camera photo into what gets sent: the full photo and a small preview.
 *
 * A normal JPEG is sent untouched (fastest, full quality). Anything else
 * (HEIC, PNG, WebP) or anything too large is drawn once and re-encoded as
 * JPEG. iOS Safari can't draw canvases above ~16.7 MP, so that is the cap.
 */

export const MAX_PIXELS = 16_000_000;
export const MAX_SIDE = 6000;
export const MAX_UNTOUCHED_BYTES = 20_000_000;
export const PREVIEW_SIDE = 1024;

export interface PreparedPhoto {
	full: Blob;
	preview: Blob;
	width: number;
	height: number;
	/** True when the original file is sent as it is. */
	untouched: boolean;
}

export class PhotoError extends Error {
	constructor(
		message: string,
		readonly kind: 'unreadable' | 'too-small' | 'encode'
	) {
		super(message);
	}
}

/** Size to draw at so the result stays within the pixel and side limits. */
export function fitWithin(
	width: number,
	height: number,
	maxPixels: number,
	maxSide: number
): { width: number; height: number } {
	const byPixels = Math.sqrt(maxPixels / (width * height));
	const bySide = maxSide / Math.max(width, height);
	const s = Math.min(1, byPixels, bySide);
	return { width: Math.max(1, Math.floor(width * s)), height: Math.max(1, Math.floor(height * s)) };
}

export function canSendUntouched(
	type: string,
	bytes: number,
	width: number,
	height: number
): boolean {
	return (
		type === 'image/jpeg' &&
		bytes <= MAX_UNTOUCHED_BYTES &&
		width * height <= MAX_PIXELS * 1.6 &&
		Math.max(width, height) <= MAX_SIDE
	);
}

async function encode(bitmap: ImageBitmap, width: number, height: number, quality: number) {
	if (typeof OffscreenCanvas !== 'undefined') {
		const canvas = new OffscreenCanvas(width, height);
		const ctx = canvas.getContext('2d');
		if (!ctx) throw new PhotoError('Canvas unavailable', 'encode');
		ctx.drawImage(bitmap, 0, 0, width, height);
		return canvas.convertToBlob({ type: 'image/jpeg', quality });
	}
	const canvas = document.createElement('canvas');
	canvas.width = width;
	canvas.height = height;
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new PhotoError('Canvas unavailable', 'encode');
	ctx.drawImage(bitmap, 0, 0, width, height);
	return new Promise<Blob>((resolve, reject) =>
		canvas.toBlob(
			(b) => (b ? resolve(b) : reject(new PhotoError('Could not encode the photo', 'encode'))),
			'image/jpeg',
			quality
		)
	);
}

export async function preparePhoto(file: Blob): Promise<PreparedPhoto> {
	let bitmap: ImageBitmap;
	try {
		// Applies the EXIF orientation, so portrait photos stay upright.
		bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
	} catch {
		throw new PhotoError(
			/heic|heif/i.test(file.type)
				? "This browser can't read HEIC photos. On iPhone, set Settings > Camera > Formats to Most Compatible, or use Safari."
				: "This file isn't a photo this browser can read.",
			'unreadable'
		);
	}
	try {
		const { width, height } = bitmap;
		if (width < 200 || height < 200) {
			throw new PhotoError('This image is too small to be a page.', 'too-small');
		}
		const untouched = canSendUntouched(file.type, file.size, width, height);
		const fullSize = fitWithin(width, height, MAX_PIXELS, MAX_SIDE);
		const full = untouched ? file : await encode(bitmap, fullSize.width, fullSize.height, 0.92);
		const p = fitWithin(width, height, Infinity, PREVIEW_SIDE);
		const preview = await encode(bitmap, p.width, p.height, 0.8);
		return {
			full,
			preview,
			width: untouched ? width : fullSize.width,
			height: untouched ? height : fullSize.height,
			untouched
		};
	} finally {
		bitmap.close();
	}
}
