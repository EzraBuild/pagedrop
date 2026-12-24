/** The parts of gifenc (https://github.com/mattdesl/gifenc) the GIF scripts use. */
declare module 'gifenc' {
	type Palette = number[][];
	interface Encoder {
		writeFrame(
			index: Uint8Array,
			width: number,
			height: number,
			opts?: {
				palette?: Palette;
				delay?: number;
				repeat?: number;
				/** 1-bit transparency for this frame, at palette entry transparentIndex. */
				transparent?: boolean;
				transparentIndex?: number;
				/** GIF disposal method; -1 (the default) leaves it to gifenc. */
				dispose?: number;
			}
		): void;
		finish(): void;
		bytes(): Uint8Array;
	}
	const gifenc: {
		GIFEncoder: () => Encoder;
		quantize: (rgba: Uint8Array | Uint8ClampedArray, maxColors: number) => Palette;
		applyPalette: (rgba: Uint8Array | Uint8ClampedArray, palette: Palette) => Uint8Array;
	};
	export default gifenc;
}
