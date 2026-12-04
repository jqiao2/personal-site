// Hand-picked framing for each flight poster (migration 0086). The page is
// /projects/flight-poster/crop; the packer in jqiao2/flight-poster reads the
// result back through scripts/flight-poster-crops.mjs export.
import { z } from 'astro/zod';
import { r2PublicUrl } from './r2';
import { FRAME_ASPECT, type Crop, type Rect } from './poster-frame';
import { supabaseAdmin } from './supabase';

/**
 * The frame as fractions of the source image. A side may run past 0..1 when
 * the poster is zoomed out to fit; the packer pads that white. The bounds are
 * loose on purpose: they only stop nonsense, the editor does the real clamping.
 */
const rect = z.object({
	x: z.number().min(-10).max(10),
	y: z.number().min(-10).max(10),
	w: z.number().gt(0).max(20),
	h: z.number().gt(0).max(20),
});

export const crop: z.ZodType<Crop> = rect.extend({ clip: rect.nullable().optional() });

export type { Crop };

export interface CropPoster {
	id: string;
	source: string;
	title: string;
	city: string;
	iata: string | null;
	src: string;
	thumb: string;
	width: number;
	height: number;
	crop: Crop | null;
	/** The poster inside the scan border, or null if the scan has none. */
	trim: Rect | null;
	croppedAt: string | null;
}

/** Same as slugify() in jqiao2/flight-poster tools/posterlib.py: the .bin's name and the R2 key. */
export function slugify(id: string): string {
	return id
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');
}

/** True if the crop keeps the panel's 3:4 shape on this image, within rounding. */
export function isPanelAspect(c: Crop, width: number, height: number): boolean {
	return Math.abs((c.w * width) / (c.h * height) - FRAME_ASPECT) < 0.01;
}

const COLUMNS = 'id, source, title, city, iata, image_path, width, height, crop, trim, cropped_at';

/** Every real poster. Generated ("drawn") ones are drawn for the frame already, so they're left out. Paged: PostgREST stops at 1000 rows. */
export async function listCropPosters(): Promise<CropPoster[]> {
	const out: CropPoster[] = [];
	const PAGE = 1000;

	for (let from = 0; ; from += PAGE) {
		const { data, error } = await supabaseAdmin
			.from('flight_poster_crops')
			.select(COLUMNS)
			.neq('source', 'drawn')
			.order('city')
			.order('id')
			.range(from, from + PAGE - 1);

		if (error) throw new Error(error.message);

		for (const r of data) {
			out.push({
				id: r.id,
				source: r.source,
				title: r.title,
				city: r.city,
				iata: r.iata,
				src: r2PublicUrl(r.image_path),
				thumb: r2PublicUrl(r.image_path.replace('/src/', '/thumb/')),
				width: r.width,
				height: r.height,
				crop: r.crop,
				trim: r.trim,
				croppedAt: r.cropped_at,
			});
		}

		if (data.length < PAGE) return out;
	}
}

/** Save a crop, or clear it with null. Returns the stored time, or null if the poster is unknown. */
export async function saveCrop(id: string, value: Crop | null): Promise<{ croppedAt: string | null } | null> {
	const { data: row, error: readError } = await supabaseAdmin
		.from('flight_poster_crops')
		.select('width, height')
		.eq('id', id)
		.maybeSingle();

	if (readError) throw new Error(readError.message);

	if (!row) return null;

	if (value && !isPanelAspect(value, row.width, row.height)) throw new Error('crop is not 3:4 on this image');

	const croppedAt = value ? new Date().toISOString() : null;

	const { error } = await supabaseAdmin
		.from('flight_poster_crops')
		.update({ crop: value, cropped_at: croppedAt })
		.eq('id', id);

	if (error) throw new Error(error.message);

	return { croppedAt };
}
