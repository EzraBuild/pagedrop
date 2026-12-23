import { describe, expect, it } from 'vitest';
import { createRGBA } from './image';
import { nextRotation, rotate } from './rotate';

/** 3x2 image where each pixel's red channel is its index. */
function img() {
	const i = createRGBA(3, 2);
	for (let p = 0; p < 6; p++) {
		i.data[p * 4] = p;
		i.data[p * 4 + 3] = 255;
	}
	return i;
}
const reds = (i: ReturnType<typeof img>) =>
	Array.from({ length: i.width * i.height }, (_, p) => i.data[p * 4]);

describe('rotate', () => {
	it('turns clockwise by 90, 180 and 270 degrees', () => {
		// 0 1 2      90:  3 0      180: 5 4 3     270: 2 5
		// 3 4 5           4 1           2 1 0          1 4
		//                 5 2                          0 3
		const r90 = rotate(img(), 90);
		expect([r90.width, r90.height]).toEqual([2, 3]);
		expect(reds(r90)).toEqual([3, 0, 4, 1, 5, 2]);
		expect(reds(rotate(img(), 180))).toEqual([5, 4, 3, 2, 1, 0]);
		expect(reds(rotate(img(), 270))).toEqual([2, 5, 1, 4, 0, 3]);
		expect(rotate(img(), 0).width).toBe(3);
	});

	it('cycles through the four rotations', () => {
		expect([nextRotation(0), nextRotation(90), nextRotation(180), nextRotation(270)]).toEqual([
			90, 180, 270, 0
		]);
	});
});
