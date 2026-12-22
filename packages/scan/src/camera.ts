/** A pinhole camera for generating test views of a flat page. Used by tests and the synthetic set. */
import type { Point, Quad } from './geometry';

export interface CameraPose {
	/** Rotation of the page plane in degrees about x (tilt), y (swing) and z (roll). */
	rx: number;
	ry: number;
	rz: number;
	/** Distance from camera to page centre, in page units. */
	distance: number;
	/** Focal length in pixels. */
	focal: number;
	/** Image size in pixels; the principal point is the centre. */
	width: number;
	height: number;
	/** Shift of the page centre in the image, as a fraction of image size. */
	shiftX?: number;
	shiftY?: number;
}

/** Projects the corners of a pageW x pageH page through the camera. */
export function projectPage(pageW: number, pageH: number, pose: CameraPose): Quad {
	const rad = Math.PI / 180;
	const [cx, sx] = [Math.cos(pose.rx * rad), Math.sin(pose.rx * rad)];
	const [cy, sy] = [Math.cos(pose.ry * rad), Math.sin(pose.ry * rad)];
	const [cz, sz] = [Math.cos(pose.rz * rad), Math.sin(pose.rz * rad)];
	const project = (px: number, py: number): Point => {
		// Page coordinates centred on the page.
		let x = px - pageW / 2;
		let y = py - pageH / 2;
		let z = 0;
		// Rz, then Ry, then Rx.
		[x, y] = [x * cz - y * sz, x * sz + y * cz];
		[x, z] = [x * cy + z * sy, -x * sy + z * cy];
		[y, z] = [y * cx - z * sx, y * sx + z * cx];
		z += pose.distance;
		return {
			x: (pose.focal * x) / z + pose.width / 2 + (pose.shiftX ?? 0) * pose.width,
			y: (pose.focal * y) / z + pose.height / 2 + (pose.shiftY ?? 0) * pose.height
		};
	};
	return [project(0, 0), project(pageW, 0), project(pageW, pageH), project(0, pageH)];
}
