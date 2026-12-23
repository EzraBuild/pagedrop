import type { EnhanceMode, PageShape, Quad, Rotation } from '@pagedrop/scan';

export type ScanRequest =
	| { id: number; op: 'detect'; key: string; photo: Blob }
	| {
			id: number;
			op: 'process';
			key: string;
			photo: Blob;
			quad: Quad;
			mode: EnhanceMode;
			rotation: Rotation;
	  };

export interface DetectResult {
	/** Corners in the photo's pixels (after EXIF rotation), or null if no page was found. */
	quad: Quad | null;
	score: number;
	width: number;
	height: number;
	ms: number;
}

export interface ProcessResult {
	/** The straightened page, full size, JPEG. */
	page: Blob;
	/** A small copy for the grid. */
	thumb: Blob;
	width: number;
	height: number;
	shape: PageShape;
	ms: number;
}

export type ScanResponse =
	| { id: number; ok: true; result: DetectResult | ProcessResult }
	| { id: number; ok: false; error: string };
