// The crop editor's geometry, kept apart from the DOM so it can be tested.
// Everything is in source-image pixels: the frame is a 3:4 window `cw` wide at
// (x, y). It moves within the poster's bounds: the whole image, or the image
// less the black or white scan border the upload script found (`trim`).
// Zoomed in, the window stays inside the bounds; zoomed out past them (to show
// all of a long or wide poster), the bounds stay inside the window and the
// packer pads the rest white.
// No server imports here: the page's client script uses this file.

/** The panel as it hangs: 1200 × 1600, portrait. */
export const FRAME_ASPECT = 3 / 4;

/** A rectangle as fractions of the source image. */
export interface Rect {
	x: number;
	y: number;
	w: number;
	h: number;
}

/**
 * The frame as fractions of the source image; may run past 0..1 when zoomed
 * out. `clip` is the part of the image that's poster (inside the scan border):
 * everything outside it is padded white. Null keeps the border.
 */
export interface Crop extends Rect {
	clip?: Rect | null;
}

/** A rectangle in source pixels: the part of the image the poster occupies. */
export interface Bounds {
	x: number;
	y: number;
	w: number;
	h: number;
}

export interface Frame {
	x: number;
	y: number;
	cw: number;
}

/** How far in the editor lets you go, past filling the frame. */
export const MAX_ZOOM = 8;

export const frameHeight = (cw: number): number => cw / FRAME_ASPECT;

/** The poster's bounds in pixels: the trim box if there is one, else the whole image. */
export function boundsOf(trim: Rect | null | undefined, w: number, h: number): Bounds {
	return trim ? { x: trim.x * w, y: trim.y * h, w: trim.w * w, h: trim.h * h } : { x: 0, y: 0, w, h };
}

/** Widest window that still has no blank edge: the packer's old centered fill. */
export const coverWidth = (b: Bounds): number => Math.min(b.w, b.h * FRAME_ASPECT);

/** Narrowest window that shows the whole poster. */
export const containWidth = (b: Bounds): number => Math.max(b.w, b.h * FRAME_ASPECT);

/** Keep the window covering the bounds, or the bounds inside the window, along one axis. */
function clampAxis(pos: number, size: number, start: number, extent: number): number {
	const lo = start + Math.min(0, extent - size);
	const hi = start + Math.max(0, extent - size);

	return Math.min(hi, Math.max(lo, pos));
}

export function clampFrame(f: Frame, b: Bounds): Frame {
	const cw = Math.min(containWidth(b), Math.max(coverWidth(b) / MAX_ZOOM, f.cw));

	return { cw, x: clampAxis(f.x, cw, b.x, b.w), y: clampAxis(f.y, frameHeight(cw), b.y, b.h) };
}

const centered = (cw: number, b: Bounds): Frame => ({
	cw,
	x: b.x + (b.w - cw) / 2,
	y: b.y + (b.h - frameHeight(cw)) / 2,
});

/** The packer's default: fill the frame, centered. */
export const defaultFrame = (b: Bounds): Frame => centered(coverWidth(b), b);

/** Same as defaultFrame but showing the whole poster. */
export const containFrame = (b: Bounds): Frame => centered(containWidth(b), b);

/** Zoom to window width `cw`, keeping source point (px, py) under the same spot of the frame. */
export function zoomAbout(f: Frame, cw: number, px: number, py: number, b: Bounds): Frame {
	const k = cw / f.cw;

	return clampFrame({ cw, x: px - (px - f.x) * k, y: py - (py - f.y) * k }, b);
}

/** Frame in pixels → fractions of the w × h image. */
export function toCrop(f: Frame, w: number, h: number): Crop {
	const r = (n: number) => Math.round(n * 1e5) / 1e5;

	return { x: r(f.x / w), y: r(f.y / h), w: r(f.cw / w), h: r(frameHeight(f.cw) / h) };
}

export function fromCrop(c: Crop, w: number, h: number, b: Bounds): Frame {
	return clampFrame({ x: c.x * w, y: c.y * h, cw: c.w * w }, b);
}

/** Zoom as the slider shows it: 1 fills the frame, below 1 shows blank edges. */
export const zoomOf = (f: Frame, b: Bounds): number => coverWidth(b) / f.cw;
