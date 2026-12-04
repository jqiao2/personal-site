// The crop editor's geometry, kept apart from the DOM so it can be tested.
// Everything is in source-image pixels: the frame is a 3:4 window `cw` wide at
// (x, y). Zoomed in, the window stays inside the image; zoomed out past the
// image (to show all of a long or wide poster), the image stays inside the
// window and the packer pads the rest white.
// No server imports here: the page's client script uses this file.

/** The panel as it hangs: 1200 × 1600, portrait. */
export const FRAME_ASPECT = 3 / 4;

/** The frame as fractions of the source image; may run past 0..1 when zoomed out. */
export interface Crop {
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

/** Widest window that still has no blank edge: the packer's old centered fill. */
export const coverWidth = (w: number, h: number): number => Math.min(w, h * FRAME_ASPECT);

/** Narrowest window that shows the whole poster. */
export const containWidth = (w: number, h: number): number => Math.max(w, h * FRAME_ASPECT);

/** Keep the window covering the image, or the image inside the window, along one axis. */
function clampAxis(pos: number, size: number, extent: number): number {
	const lo = Math.min(0, extent - size);
	const hi = Math.max(0, extent - size);

	return Math.min(hi, Math.max(lo, pos));
}

export function clampFrame(f: Frame, w: number, h: number): Frame {
	const cw = Math.min(containWidth(w, h), Math.max(coverWidth(w, h) / MAX_ZOOM, f.cw));

	return { cw, x: clampAxis(f.x, cw, w), y: clampAxis(f.y, frameHeight(cw), h) };
}

/** The packer's default: fill the frame, centered. */
export function defaultFrame(w: number, h: number): Frame {
	const cw = coverWidth(w, h);

	return { cw, x: (w - cw) / 2, y: (h - frameHeight(cw)) / 2 };
}

/** Same as defaultFrame but showing the whole poster. */
export function containFrame(w: number, h: number): Frame {
	const cw = containWidth(w, h);

	return { cw, x: (w - cw) / 2, y: (h - frameHeight(cw)) / 2 };
}

/** Zoom to window width `cw`, keeping source point (px, py) under the same spot of the frame. */
export function zoomAbout(f: Frame, cw: number, px: number, py: number, w: number, h: number): Frame {
	const k = cw / f.cw;

	return clampFrame({ cw, x: px - (px - f.x) * k, y: py - (py - f.y) * k }, w, h);
}

export function toCrop(f: Frame, w: number, h: number): Crop {
	const r = (n: number) => Math.round(n * 1e5) / 1e5;

	return { x: r(f.x / w), y: r(f.y / h), w: r(f.cw / w), h: r(frameHeight(f.cw) / h) };
}

export function fromCrop(c: Crop, w: number, h: number): Frame {
	return clampFrame({ x: c.x * w, y: c.y * h, cw: c.w * w }, w, h);
}

/** Zoom as the slider shows it: 1 fills the frame, below 1 shows blank edges. */
export const zoomOf = (f: Frame, w: number, h: number): number => coverWidth(w, h) / f.cw;
