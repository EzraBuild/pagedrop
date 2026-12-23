/// <reference lib="webworker" />
/**
 * Page processing off the main thread: decode, find the corners, straighten.
 * Messages: { id, op, ... } in, { id, ok, result | error } out.
 */
import {
	type EnhanceMode,
	type Quad,
	type RGBAImage,
	type Rotation,
	detectPage,
	enhance,
	downscale,
	outputSize,
	rotate,
	warpPage
} from '@pagedrop/scan';
import type { DetectResult, ProcessResult, ScanRequest } from './scan-types';

const THUMB_SIDE = 600;

/** The last decoded photo, so "detect" then "process" decodes once. */
let cached: { key: string; image: RGBAImage } | null = null;

async function decode(key: string, photo: Blob): Promise<RGBAImage> {
	if (cached?.key === key) return cached.image;
	const bmp = await createImageBitmap(photo, { imageOrientation: 'from-image' });
	const canvas = new OffscreenCanvas(bmp.width, bmp.height);
	const ctx = canvas.getContext('2d', { willReadFrequently: true });
	if (!ctx) throw new Error('2D canvas unavailable in worker');
	ctx.drawImage(bmp, 0, 0);
	bmp.close();
	const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
	const image = { width: data.width, height: data.height, data: data.data };
	cached = { key, image };
	return image;
}

async function encode(img: RGBAImage, quality: number): Promise<Blob> {
	const canvas = new OffscreenCanvas(img.width, img.height);
	const ctx = canvas.getContext('2d');
	if (!ctx) throw new Error('2D canvas unavailable in worker');
	ctx.putImageData(
		new ImageData(img.data as Uint8ClampedArray<ArrayBuffer>, img.width, img.height),
		0,
		0
	);
	return canvas.convertToBlob({ type: 'image/jpeg', quality });
}

async function detect(key: string, photo: Blob): Promise<DetectResult> {
	const t0 = performance.now();
	const image = await decode(key, photo);
	const found = detectPage(image);
	return {
		quad: found?.quad ?? null,
		score: found?.score ?? 0,
		width: image.width,
		height: image.height,
		ms: performance.now() - t0
	};
}

async function process(
	key: string,
	photo: Blob,
	quad: Quad,
	mode: EnhanceMode,
	rotation: Rotation
): Promise<ProcessResult> {
	const t0 = performance.now();
	const image = await decode(key, photo);
	const size = outputSize(quad, image);
	const page = rotate(
		enhance(warpPage(image, quad, size.width, size.height, size.trim), mode),
		rotation
	);
	const [full, thumb] = await Promise.all([
		encode(page, 0.9),
		encode(downscale(page, THUMB_SIDE).image, 0.82)
	]);
	return {
		page: full,
		thumb,
		width: page.width,
		height: page.height,
		shape: size.shape,
		ms: performance.now() - t0
	};
}

self.onmessage = async (ev: MessageEvent<ScanRequest>) => {
	const req = ev.data;
	try {
		const result =
			req.op === 'detect'
				? await detect(req.key, req.photo)
				: await process(req.key, req.photo, req.quad, req.mode, req.rotation);
		self.postMessage({ id: req.id, ok: true, result });
	} catch (err) {
		self.postMessage({
			id: req.id,
			ok: false,
			error: err instanceof Error ? err.message : String(err)
		});
	}
};
