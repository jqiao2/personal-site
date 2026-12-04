// Scan-border detection on made-up scans.
//
// Run: node scripts/poster-trim.test.mjs
import assert from 'node:assert/strict';
import sharp from 'sharp';
import { detectTrim } from './poster-trim.mjs';

/**
 * A w × h RGB poster: noisy beige paper, with an optional flat border, a gray
 * calibration strip on the bottom board, a color one on the left board, or light
 * lettering on the top border (a printed title band, not a board).
 */
async function scan({ w = 800, h = 1200, border = 0, color = 0, sides = 'tlbr', strip = false, colorStrip = false, letters = false } = {}) {
	const px = Buffer.alloc(w * h * 3);

	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const i = (y * w + x) * 3;

			const inBorder =
				(sides.includes('t') && y < border) ||
				(sides.includes('b') && y >= h - border) ||
				(sides.includes('l') && x < border) ||
				(sides.includes('r') && x >= w - border);

			// a gray-step chart across the middle 40% of the bottom board
			const inStrip = strip && y >= h - border + 8 && y < h - 8 && x > w * 0.3 && x < w * 0.7;
			// red, yellow, green, blue, white patches down the middle 40% of the left board
			const inColor = colorStrip && x >= 8 && x < border - 8 && y > h * 0.3 && y < h * 0.7;
			const patch = [[200, 40, 40], [230, 210, 40], [40, 160, 60], [40, 60, 200], [245, 245, 245]][Math.floor(y / 30) % 5];
			// capital-letter-sized light blocks across the middle of the top band
			const inLetter = letters && y >= border * 0.25 && y < border * 0.75 && x > w * 0.08 && x < w * 0.92 && x % 24 < 12;
			const v = inStrip ? 40 + (Math.floor(x / 20) % 6) * 40 : inLetter ? 235 : inBorder ? color : 120 + ((x * 7 + y * 13) % 90);
			const rgb = inColor ? patch : inStrip || inLetter ? [v, v, v] : inBorder ? [color, color, color] : [v, v, v - 20];

			px[i] = rgb[0];
			px[i + 1] = rgb[1];
			px[i + 2] = rgb[2];
		}
	}

	return sharp(px, { raw: { width: w, height: h, channels: 3 } }).jpeg().toBuffer();
}

const near = (a, b, eps = 0.012) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

// No border: nothing to trim.
assert.equal(await detectTrim(await scan()), null);

// Black border all round, 40 px on an 800 × 1200 scan.
{
	const t = await detectTrim(await scan({ border: 40, color: 5 }));

	near(t.x, 40 / 800 + 0.004);
	near(t.y, 40 / 1200 + 0.004);
	near(t.x + t.w, 1 - 40 / 800 - 0.004);
	near(t.y + t.h, 1 - 40 / 1200 - 0.004);
}

// White scanner bed on the left and bottom only.
{
	const t = await detectTrim(await scan({ border: 60, color: 250, sides: 'lb' }));

	near(t.x, 60 / 800 + 0.004);
	near(t.y, 0);
	near(t.x + t.w, 1);
	near(t.y + t.h, 1 - 60 / 1200 - 0.004);
}

// A huge flat band (artwork, not a border) is capped at 15% of the side.
{
	const t = await detectTrim(await scan({ border: 500, color: 10, sides: 't' }));

	assert.ok(t.y <= 0.15 + 0.005, String(t.y));
}

// A calibration strip on the bottom board is cut off with the board.
{
	const t = await detectTrim(await scan({ border: 60, color: 8, strip: true }));

	near(t.y + t.h, 1 - 60 / 1200 - 0.004);
	near(t.x, 60 / 800 + 0.004);
}

// Dark artwork that fades in (no step) isn't taken for board: only the flat part goes.
{
	const t = await detectTrim(await scan({ border: 30, color: 8, sides: 'b' }));

	near(t.y + t.h, 1 - 30 / 1200 - 0.004);
}

// A color strip on the left board is cut off with the board.
{
	const t = await detectTrim(await scan({ border: 80, color: 12, sides: 'l', colorStrip: true }));

	near(t.x, 80 / 800 + 0.004);
	near(t.y, 0);
}

// A dark title band at the top with light lettering is artwork, though the paper below is much
// brighter: only its flat margin above the letters goes, not the lettering.
{
	const t = await detectTrim(await scan({ border: 120, color: 10, sides: 't', letters: true }));

	near(t.y, 30 / 1200 + 0.004);
}

console.log('poster-trim: all passed');
