// A rough look at a poster on the Spectra 6 glass: Floyd–Steinberg dither to
// the six pure inks, as tools/posterlib.py quantize() does, then paint each ink
// in its approximate on-glass color (posterlib MEASURED_RGB). Close enough to
// judge whether a face or a title survives the crop, not a calibrated proof.

const PURE: [number, number, number][] = [
	[0, 0, 0],
	[255, 255, 255],
	[255, 255, 0],
	[255, 0, 0],
	[0, 0, 255],
	[0, 255, 0],
];

const GLASS: [number, number, number][] = [
	[28, 28, 32],
	[225, 225, 218],
	[226, 206, 40],
	[164, 34, 36],
	[36, 74, 150],
	[48, 100, 64],
];

/** Dither the canvas's current pixels in place. */
export function ditherToInks(canvas: HTMLCanvasElement): void {
	const ctx = canvas.getContext('2d', { willReadFrequently: true });

	if (!ctx) return;

	const { width: w, height: h } = canvas;
	const img = ctx.getImageData(0, 0, w, h);
	const px = img.data;
	const err = new Float32Array(w * h * 3);

	for (let i = 0; i < w * h; i++) {
		err[i * 3] = px[i * 4];
		err[i * 3 + 1] = px[i * 4 + 1];
		err[i * 3 + 2] = px[i * 4 + 2];
	}

	const spread = (x: number, y: number, k: number, dr: number, dg: number, db: number) => {
		if (x < 0 || x >= w || y >= h) return;

		const j = (y * w + x) * 3;

		err[j] += dr * k;
		err[j + 1] += dg * k;
		err[j + 2] += db * k;
	};

	for (let y = 0; y < h; y++) {
		for (let x = 0; x < w; x++) {
			const i = y * w + x;
			const r = err[i * 3];
			const g = err[i * 3 + 1];
			const b = err[i * 3 + 2];

			let best = 0;
			let bestD = Infinity;

			for (let k = 0; k < PURE.length; k++) {
				const [pr, pg, pb] = PURE[k];
				const d = (r - pr) ** 2 + (g - pg) ** 2 + (b - pb) ** 2;

				if (d < bestD) {
					bestD = d;
					best = k;
				}
			}

			const [pr, pg, pb] = PURE[best];
			const dr = r - pr;
			const dg = g - pg;
			const db = b - pb;

			spread(x + 1, y, 7 / 16, dr, dg, db);
			spread(x - 1, y + 1, 3 / 16, dr, dg, db);
			spread(x, y + 1, 5 / 16, dr, dg, db);
			spread(x + 1, y + 1, 1 / 16, dr, dg, db);

			const [gr, gg, gb] = GLASS[best];

			px[i * 4] = gr;
			px[i * 4 + 1] = gg;
			px[i * 4 + 2] = gb;
			px[i * 4 + 3] = 255;
		}
	}

	ctx.putImageData(img, 0, 0);
}
