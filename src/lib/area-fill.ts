// Loading the places around one point into the gazetteer, on demand.
//
// The gazetteer was built by importing whole cities ahead of time: New York,
// San Diego, Seattle. That leaves every other place a meal happens (a weekend in
// Cape May, a week in Lisbon) with only the live geocoder, which matches whole
// names on OpenStreetMap and nothing else. This fills the gap the moment it is
// needed: given where you are, or where a photograph was taken, it reads
// Overture and OpenStreetMap for the surrounding blocks and stores what they
// know, so the composer and the photo inbox can search it like any other city.
//
// Both reads are storable sources (see migration 0032), and the write is the
// same upsert on (source, source_id) the importer does, so loading an area twice
// refreshes it rather than duplicating it.
import { meters } from './food-inbox-group';
import { osmInBox } from './osm-places';
import { bboxAround, overtureInBox, type SourceRow } from './overture';
import { supabaseAdmin, supabasePublic } from './supabase';

/** How far out from the point to load. A walkable neighborhood, not a city. */
export const FILL_RADIUS_M = 1500;

/**
 * An area with at least this many places already stored has been loaded
 * before (or imported whole), so asking again is skipped unless forced.
 */
const COVERED = 40;

export interface FillResult {
	/** True when the area already had places and nothing was fetched. */
	covered: boolean;
	overture: number;
	osm: number;
	written: number;
	/** A source that failed, by name, so the caller can say which. */
	failed: string[];
}

/**
 * OpenStreetMap rows rarely carry a city or country tag. Borrow both from the
 * nearest Overture place, which nearly always has them.
 */
export function borrowWhere(osm: SourceRow[], overture: SourceRow[]): SourceRow[] {
	const placed = overture.filter((o) => o.city || o.country);

	if (placed.length === 0) return osm;

	return osm.map((r) => {
		if (r.city && r.country) return r;
		let best = placed[0];
		let bestD = Infinity;

		for (const o of placed) {
			const d = meters(r, o);

			if (d < bestD) {
				best = o;
				bestD = d;
			}
		}

		return {
			...r,
			city: r.city ?? best.city,
			region: r.region ?? best.region,
			country: r.country ?? best.country,
		};
	});
}

async function storedNear(point: { lat: number; lng: number }, radiusM: number): Promise<number> {
	const [w, s, e, n] = bboxAround(point, radiusM);

	const { count, error } = await supabasePublic
		.from('place_sources')
		.select('id', { count: 'exact', head: true })
		.gte('lat', s)
		.lte('lat', n)
		.gte('lng', w)
		.lte('lng', e);

	if (error) throw new Error(error.message);

	return count ?? 0;
}

/** Write rows to the gazetteer. Returns how many went in. */
export async function storeRows(rows: SourceRow[]): Promise<number> {
	const CHUNK = 500;
	const now = new Date().toISOString();
	let written = 0;

	for (let i = 0; i < rows.length; i += CHUNK) {
		const slice = rows.slice(i, i + CHUNK).map((r) => ({ ...r, imported_at: now }));
		const { error } = await supabaseAdmin.from('place_sources').upsert(slice, { onConflict: 'source,source_id' });

		if (error) throw new Error(error.message);
		written += slice.length;
	}

	return written;
}

/** Load the places around `point`. Only the owner's routes call this. */
export async function fillArea(
	point: { lat: number; lng: number },
	{ radiusM = FILL_RADIUS_M, force = false } = {},
): Promise<FillResult> {
	// Checked over the inner half of the radius: a point at the edge of an
	// imported city should still load the side that was never imported.
	if (!force && (await storedNear(point, radiusM / 2)) >= COVERED) {
		return { covered: true, overture: 0, osm: 0, written: 0, failed: [] };
	}

	const box = bboxAround(point, radiusM);
	const [ov, osm] = await Promise.allSettled([overtureInBox(box), osmInBox(box)]);

	const failed: string[] = [];
	const overture = ov.status === 'fulfilled' ? ov.value : (failed.push('Overture'), []);
	const osmRows = osm.status === 'fulfilled' ? borrowWhere(osm.value, overture) : (failed.push('OpenStreetMap'), []);

	if (failed.length === 2) throw new Error('neither Overture nor OpenStreetMap answered');

	const written = await storeRows([...overture, ...osmRows]);

	return { covered: false, overture: overture.length, osm: osmRows.length, written, failed };
}
