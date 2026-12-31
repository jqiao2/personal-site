// Preparing a photograph for upload, in the browser, before it is ever sent.
// Pulled out of MealEditor.astro so the composer's script is DOM wiring and this
// is the pixel work — decode, measure, shrink, encode. Browser-only (it uses
// createImageBitmap, canvas and URL), so it is imported by the editor's client
// <script>, never by anything server-side.
//
// MEASURED here because the mixed-orientation wall needs each photo's aspect
// ratio and the browser has to decode the image to show the thumbnail anyway —
// measuring it again on the server would mean decoding every upload twice.
//
// SHRUNK here because a phone photograph does not fit through the door. A modern
// iPhone writes 5–12 MB per frame; Vercel refuses a serverless request body over
// 4.5 MB with a platform-level 413, so the full-size original could never reach
// the endpoint no matter what the endpoint permitted.
//
// The size is chosen against what the page actually paints, because the bucket is
// served raw — there is no CDN transform and no srcset behind these URLs, so
// whatever is stored is what every reader downloads. The largest render on the
// site is a lone photograph at `min(64vh, 520px)` tall, about 780 px wide at 3:2;
// the widest is a phone's 360 px column. A 1600 px long edge covers the first at
// 2× and the second at 3×, and is half the pixels — a quarter of the area — of
// the 2200 px this used to keep. Instagram stores 1080 px for the same job, so
// this is still the generous end of reasonable.

/** A photograph chosen in the browser, decoded/measured/shrunk, ready to send. */
export interface PreparedPhoto {
	file: File;
	/** An object URL for the preview thumbnail; the caller owns revoking it. */
	url: string;
	width: number;
	height: number;
}

/** Long edge, in pixels, of a stored photograph. */
export const MAX_EDGE = 1600;

/** Encoder quality, for either format. */
const QUALITY = 0.82;

/**
 * Encode a canvas, preferring WebP — roughly a quarter smaller than JPEG at
 * matching quality, and every browser that can run this editor can display it.
 *
 * The result's own type is what decides, not a feature test, because `toBlob`
 * does not report an unsupported format: it silently encodes a PNG instead,
 * which for a photograph is several times larger than the JPEG it was standing
 * in for. Asking the blob what it came out as is the only answer that cannot be
 * wrong.
 */
async function encode(canvas: HTMLCanvasElement): Promise<Blob | null> {
	const webp = await new Promise<Blob | null>((resolve) =>
		canvas.toBlob(resolve, 'image/webp', QUALITY),
	);

	if (webp?.type === 'image/webp') return webp;

	return new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', QUALITY));
}

/**
 * Decode, measure and re-encode a picked file into an uploadable, or throw a
 * message for the owner when it can't be.
 *
 * ALWAYS re-encoded, however small it already is. The bucket is public, and the
 * file a phone writes carries where it was taken; the canvas keeps the pixels
 * and nothing else. The original is never sent as a fallback for the same reason.
 */
export async function preparePhoto(file: File): Promise<PreparedPhoto> {
	// `from-image` so a portrait held sideways is stored the way up it was taken:
	// the EXIF rotation a phone records is applied to the pixels here, and canvas
	// would otherwise drop it on re-encoding.
	let bitmap: ImageBitmap | null = null;

	try {
		bitmap = await createImageBitmap(file, { imageOrientation: 'from-image' });
	} catch {
		throw new Error(`${file.name}: this browser can't read that photo format.`);
	}

	const { width, height } = bitmap;
	const scale = Math.min(1, MAX_EDGE / Math.max(width, height));

	const w = Math.round(width * scale);
	const h = Math.round(height * scale);
	const canvas = document.createElement('canvas');
	canvas.width = w;
	canvas.height = h;
	canvas.getContext('2d')?.drawImage(bitmap, 0, 0, w, h);
	bitmap.close();
	const blob = await encode(canvas);

	if (!blob) throw new Error(`${file.name}: could not process that photo.`);

	// The extension has to follow the re-encode: the server derives the stored
	// object's name from this one, and a JPEG called .heic would be served with
	// the wrong type for the rest of its life.
	const ext = blob.type === 'image/webp' ? 'webp' : 'jpg';
	const name = `${file.name.replace(/\.[^.]+$/, '') || 'photo'}.${ext}`;
	const shrunk = new File([blob], name, { type: blob.type });

	return { file: shrunk, url: URL.createObjectURL(shrunk), width: w, height: h };
}
