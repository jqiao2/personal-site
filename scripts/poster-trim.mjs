// Finds the black or white scanner border around a poster scan, so the crop
// tool and the packer can leave it out. Used by flight-poster-crops.mjs upload.
//
// Works on a small grayscale copy. From each edge it walks inward while the
// line is a border line: nearly all of it very dark or very light, and flat
// (a scanner bed or backing board, not printed artwork with texture). It stops
// at the first line that isn't, and never takes more than MAX_SIDE of a side.
// A detected side gets a small extra inset so the board's shadow goes too.
import sharp from 'sharp';

const SIZE = 600;

const MAX_SIDE = 0.15;

const DARK = 70;

const LIGHT = 232;

const SHARE = 0.9;

const INSET = 0.004;

/** Is this run of luma values a border line? */
function isBorder(values) {
	let dark = 0;
	let light = 0;

	for (const v of values) {
		if (v < DARK) dark++;
		else if (v > LIGHT) light++;
	}

	return dark / values.length >= SHARE || light / values.length >= SHARE;
}

/** How many lines from one edge are border; `line(i)` gives the i-th line in from that edge. */
function walk(count, line) {
	const max = Math.floor(count * MAX_SIDE);
	let n = 0;

	while (n < max && isBorder(line(n))) n++;

	return n;
}

/**
 * Border of a w × h luma image (row-major Uint8Array) as fractions
 * {x, y, w, h} of the poster inside it, or null if there is none.
 */
export function trimFromLuma(px, w, h) {
	const row = (y) => px.subarray(y * w, (y + 1) * w);

	const col = (x) => {
		const out = new Uint8Array(h);

		for (let y = 0; y < h; y++) out[y] = px[y * w + x];

		return out;
	};

	const top = walk(h, (i) => row(i));
	const bottom = walk(h, (i) => row(h - 1 - i));
	const left = walk(w, (i) => col(i));
	const right = walk(w, (i) => col(w - 1 - i));

	if (top + bottom + left + right === 0) return null;

	const pad = (n) => (n ? INSET : 0);
	const x0 = left / w + pad(left);
	const y0 = top / h + pad(top);
	const x1 = 1 - right / w - pad(right);
	const y1 = 1 - bottom / h - pad(bottom);
	const r = (n) => Math.round(n * 1e5) / 1e5;

	return { x: r(x0), y: r(y0), w: r(x1 - x0), h: r(y1 - y0) };
}

/** Trim box of an image file's bytes (EXIF orientation applied), or null. */
export async function detectTrim(input) {
	const { data, info } = await sharp(input, { limitInputPixels: false })
		.rotate()
		.resize(SIZE, SIZE, { fit: 'inside' })
		.greyscale()
		.raw()
		.toBuffer({ resolveWithObject: true });

	return trimFromLuma(new Uint8Array(data.buffer, data.byteOffset, info.width * info.height), info.width, info.height);
}
