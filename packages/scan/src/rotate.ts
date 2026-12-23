import { type RGBAImage, createRGBA } from './image';

export type Rotation = 0 | 90 | 180 | 270;

export const nextRotation = (r: Rotation): Rotation => ((r + 90) % 360) as Rotation;

/** Rotates clockwise by a multiple of 90 degrees. */
export function rotate(img: RGBAImage, deg: Rotation): RGBAImage {
	if (deg === 0) return img;
	const { width: w, height: h, data: src } = img;
	const turn = deg === 180;
	const out = createRGBA(turn ? w : h, turn ? h : w);
	const W = out.width;
	const s32 = new Uint32Array(src.buffer, src.byteOffset, w * h);
	const d32 = new Uint32Array(out.data.buffer);
	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const v = s32[y * w + x]!;
			if (deg === 90) d32[x * W + (h - 1 - y)] = v;
			else if (deg === 180) d32[(h - 1 - y) * W + (w - 1 - x)] = v;
			else d32[(w - 1 - x) * W + y] = v;
		}
	}
	return out;
}
