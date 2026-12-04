// The crop editor's geometry: clamping, zoom about a point, and the round trip
// through the stored fractions.
//
// Run: node --import ./scripts/ts-hook.mjs scripts/poster-frame.test.mjs
import assert from 'node:assert/strict';
import {
	MAX_ZOOM,
	boundsOf,
	clampFrame,
	containFrame,
	defaultFrame,
	frameHeight,
	fromCrop,
	toCrop,
	zoomAbout,
	zoomOf,
} from '../src/lib/poster-frame.ts';

const B = (w, h) => ({ x: 0, y: 0, w, h });

const near = (a, b, eps = 1e-6) => assert.ok(Math.abs(a - b) < eps, `${a} ≉ ${b}`);

// A tall poster (1000 × 2000): fill takes the full width and centers vertically.
{
	const f = defaultFrame(B(1000, 2000));

	near(f.cw, 1000);
	near(frameHeight(f.cw), 4000 / 3);
	near(f.x, 0);
	near(f.y, (2000 - 4000 / 3) / 2);
	near(zoomOf(f, B(1000, 2000)), 1);
}

// A wide poster (1600 × 1000): fill takes the full height, matching ImageOps.fit's center crop.
{
	const f = defaultFrame(B(1600, 1000));

	near(frameHeight(f.cw), 1000);
	near(f.cw, 750);
	near(f.x, 425);
	near(f.y, 0);
}

// Zoomed in, the window can't leave the image.
{
	const f = clampFrame({ cw: 500, x: -300, y: 5000 }, B(1000, 2000));

	near(f.x, 0);
	near(f.y, 2000 - frameHeight(500));
}

// Zoom is capped both ways: MAX_ZOOM in, whole poster out.
{
	near(clampFrame({ cw: 1, x: 0, y: 0 }, B(1000, 2000)).cw, 1000 / MAX_ZOOM);
	near(clampFrame({ cw: 99999, x: 0, y: 0 }, B(1000, 2000)).cw, 1500);
}

// Zoomed out, the image stays inside the window (padding goes around it).
{
	const c = containFrame(B(1000, 2000));

	near(c.cw, 1500);
	near(c.y, 0);
	near(c.x, -250);

	const pushed = clampFrame({ ...c, x: 100 }, B(1000, 2000));

	near(pushed.x, 0);

	const other = clampFrame({ ...c, x: -900 }, B(1000, 2000));

	near(other.x, -500);
}

// Zooming keeps the point under the cursor fixed.
{
	const f = defaultFrame(B(1000, 2000));
	const z = zoomAbout(f, 500, 250, 800, B(1000, 2000));

	near((250 - z.x) / z.cw, (250 - f.x) / f.cw);
	near((800 - z.y) / frameHeight(z.cw), (800 - f.y) / frameHeight(f.cw));
}

// Fractions round-trip and keep the 3:4 shape in pixels.
{
	const f = { cw: 640, x: 120, y: 333 };
	const c = toCrop(f, 1000, 2000);

	near((c.w * 1000) / (c.h * 2000), 0.75, 1e-4);

	const back = fromCrop(c, 1000, 2000, B(1000, 2000));

	near(back.cw, 640, 0.01);
	near(back.x, 120, 0.01);
	near(back.y, 333, 0.01);
}

// A scan border: the frame works inside the trim box, not the whole image.
{
	const b = boundsOf({ x: 0.1, y: 0.05, w: 0.8, h: 0.9 }, 1000, 2000);

	near(b.x, 100);
	near(b.w, 800);

	const whole = containFrame(b);

	near(whole.cw, 1350);
	near(whole.y, 100);
	near(whole.x, 100 - (1350 - 800) / 2);

	const fill = defaultFrame(b);

	near(fill.cw, 800);
	near(fill.x, 100);

	const pushed = clampFrame({ cw: 400, x: 0, y: 0 }, b);

	near(pushed.x, 100);
	near(pushed.y, 100);
}

console.log('poster-frame: all passed');
