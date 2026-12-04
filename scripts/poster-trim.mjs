// Finds the black or white scanner border around a poster scan, so the crop
// tool and the packer can leave it out. Used by flight-poster-crops.mjs upload.
//
// Works on a small grayscale copy. From each edge it walks inward while the
// line is a border line: nearly all of it very dark or very light, and flat
// (a scanner bed or backing board, not printed artwork with texture). It stops
// at the first line that isn't, and never takes more than MAX_SIDE of a side.
// A detected side gets a small extra inset so the board's shadow goes too.
//
// Library of Congress scans often have a color/gray calibration strip lying on
// the dark backing board, so those lines are only partly dark. A second, looser
// walk counts a line as board when at least half of it is very dark, and its
// extra depth is kept only if the board really ends there: the lines just
// inside are much brighter than the lines just outside, and the extra lines
// are long runs of board with the strip in them, not dark artwork: a title band
// with lettering on it also ends in a step, but its letters chop every line
// into many short dark runs. And the walk must stop at the paper's edge, not
// halfway through a line of lettering: the first lines inside aren't busy either.
import sharp from 'sharp';

const SIZE = 600;

const MAX_SIDE = 0.15;

const DARK = 70;

const LIGHT = 232;

const SHARE = 0.9;

/** The looser walk: share of very dark pixels for a board line with a strip on it. */
const BOARD_SHARE = 0.5;

/** How much brighter (mean luma) the poster must be than the board where the loose walk stops. */
const BOARD_STEP = 50;

/** Most dark/light changes along a loose board line (median over the extra lines). */
const BOARD_EDGES = 8;

/** Most dark/light changes along the first lines inside, where the loose walk stopped. */
const INNER_EDGES = 20;

const INSET = 0.004;

function shares(values) {
	let dark = 0;
	let light = 0;

	for (const v of values) {
		if (v < DARK) dark++;
		else if (v > LIGHT) light++;
	}

	return { dark: dark / values.length, light: light / values.length };
}

/** Is this run of luma values a border line? */
function isBorder(values) {
	const s = shares(values);

	return s.dark >= SHARE || s.light >= SHARE;
}

/** A dark board line that may carry a calibration strip. */
const isBoard = (values) => shares(values).dark >= BOARD_SHARE;

/** How often a line switches between very dark and not. */
function edges(values) {
	let n = 0;

	for (let i = 1; i < values.length; i++) if (values[i] < DARK !== values[i - 1] < DARK) n++;

	return n;
}

function medianEdges(lines) {
	const counts = lines.map(edges).sort((a, b) => a - b);

	return counts[counts.length >> 1];
}

function meanOf(lines) {
	let sum = 0;
	let n = 0;

	for (const values of lines) {
		for (const v of values) sum += v;

		n += values.length;
	}

	return n ? sum / n : 0;
}

/** How many lines from one edge are border; `line(i)` gives the i-th line in from that edge. */
function walk(count, line) {
	const max = Math.floor(count * MAX_SIDE);
	let strict = 0;

	while (strict < max && isBorder(line(strict))) strict++;

	let loose = 0;

	while (loose < max && isBoard(line(loose))) loose++;

	if (loose <= strict || loose < 2 || loose + 3 > count) return strict;

	const outside = meanOf([line(loose - 2), line(loose - 1)]);
	const inside = meanOf([line(loose + 1), line(loose + 2)]);

	if (inside - outside < BOARD_STEP) return strict;

	const extra = Array.from({ length: loose - strict }, (_, i) => line(strict + i));

	if (medianEdges(extra) > BOARD_EDGES) return strict;

	return Math.min(edges(line(loose + 1)), edges(line(loose + 2))) <= INNER_EDGES ? loose : strict;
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
