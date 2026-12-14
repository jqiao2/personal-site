// The candidate list behind every "what place is this?" field, in one place.
//
// Three fields ask that question — the to-try composer, the log-a-meal
// composer and the Place it dialog — and all three want the same answer: our
// own imported copies first, the live geocoder behind them, merged into one
// list with the source named on every row. It was written out three times
// before this module existed, and the copies had already drifted: one of them
// silently took the top hit rather than offering the list.
//
// OUR OWN COPIES FIRST, and not only because they are faster. The imported
// gazetteer has the places this city is actually made of — every permitted
// kitchen in the five boroughs — where the live geocoder has whatever a mapper
// got round to. The geocoder still runs, because it knows everywhere that is
// not New York.
//
// THIS RUNS IN THE BROWSER. Both routes it calls are owner-gated and paced
// server-side, which is the whole reason the lookup goes through them rather
// than at Nominatim directly.

import { samePlace } from './place-match';

export interface GeoHit {
	/** Which body said so. Absent means the live geocoder. */
	source?: string;
	/** Every source behind the row, when several were merged into it. */
	sources?: string[];
	sourceLabel?: string;
	name: string;
	display: string;
	lat: number;
	lng: number;
	neighborhood: string | null;
	city: string | null;
	stateRegion: string | null;
	country: string | null;
	kind: string | null;
	cuisines: string[];
	address: string;
	/** True only when lat/lng is the place itself, not the middle of an area. */
	precise: boolean;
}

export interface PlaceLookup {
	hits: GeoHit[];
	/**
	 * Whether anything answered at all.
	 *
	 * "Nothing was found" and "nobody replied" are different sentences and want
	 * different words on screen, which is why this is reported separately from
	 * an empty list. Callers that treat both the same — the composers, where an
	 * unplaced entry is a perfectly good outcome — can ignore it.
	 */
	reachable: boolean;
}

/**
 * Look a restaurant up by NAME, not by address — you know what a place is
 * called, and you are usually adding it because someone said the name out
 * loud. `hint` is whatever the form knows about where it is; it is appended to
 * the geocoder's query, which is what separates the four Tacos El Bronco from
 * each other. The gazetteer searches on the name alone, because it is already
 * ranked and the hint is prose.
 */
export async function lookupPlaces(
	name: string,
	hint = '',
	near: { lat: number; lng: number } | null = lastFill,
): Promise<PlaceLookup> {
	const q = hint ? `${name}, ${hint}` : name;
	const at = near ? `&lat=${near.lat}&lng=${near.lng}` : '';
	let reachable = true;

	try {
		const [local, geo] = await Promise.all([
			fetch(`/api/restaurants/gazetteer?q=${encodeURIComponent(name)}${at}`)
				.then((r) => (r.ok ? r.json() : { hits: [] }))
				.catch(() => ({ hits: [] })),
			fetch(`/api/restaurants/geocode?q=${encodeURIComponent(q)}`)
				.then((r) => (r.ok ? r : Promise.reject(new Error(String(r.status)))))
				.then((r) => r.json())
				.catch((e: unknown) => {
					// A 502 is our own route reporting that Nominatim was asked and
					// gave nothing usable back — the site is up, the answer is empty.
					// Anything else is the route itself not answering.
					if (String((e as Error).message) !== '502') reachable = false;

					return { hits: [] };
				}),
		]);

		const mine: GeoHit[] = ((local.hits ?? []) as Record<string, unknown>[]).map((h) => ({
			source: h.source as string,
			// SAFETY: the gazetteer route answers GazetteerHit rows, whose
			// `sources` is a string array and whose `source` is a string.
			sources: (h.sources as string[]) ?? [h.source as string],
			sourceLabel: h.sourceLabel as string,
			name: h.name as string,
			display: [h.name, h.address, h.locality].filter(Boolean).join(', '),
			lat: h.lat as number,
			lng: h.lng as number,
			neighborhood: (h.locality as string) ?? null,
			city: (h.city as string) ?? null,
			stateRegion: (h.region as string) ?? null,
			country: (h.country as string) ?? null,
			kind: null,
			cuisines: (h.cuisines as string[]) ?? [],
			address: (h.address as string) ?? '',
			// An imported row is a point on a building, which is the thing
			// `precise` exists to distinguish.
			precise: true,
		}));

		const osm: GeoHit[] = ((geo.hits ?? []) as GeoHit[]).map((h) => ({
			...h,
			source: 'osm',
			sourceLabel: 'OpenStreetMap',
		}));

		// Our own copies answering at all is proof enough that the lookup worked,
		// whatever the geocoder did.
		if (mine.length > 0) reachable = true;
		// Same place from two sources is one row: ours wins, because it already
		// carries every imported source's view of it. The geocoder's row is
		// dropped when it has a name already offered, or when it is the same
		// place by the gazetteer's own test (a name inside the other, nearby).
		const seen = new Set(mine.map((h) => h.name.toLowerCase()));

		const fresh = osm.filter(
			(h) =>
				!seen.has(h.name.toLowerCase()) &&
				!(h.precise && mine.some((m) => samePlace({ ...m, source: 'gazetteer' }, { ...h, source: 'geocoder' }))),
		);

		return { hits: [...mine, ...fresh], reachable };
	} catch {
		return { hits: [], reachable: false };
	}
}

/** "Sunset Park, Brooklyn" — the words a hit contributes to a location line. */
export function hitWhere(hit: GeoHit): string {
	return [hit.neighborhood, hit.city].filter(Boolean).join(', ');
}

/**
 * Where places were last loaded, so the searches that follow rank by distance
 * from there: after loading Lisbon, "cafe" means the cafes around you.
 */
let lastFill: { lat: number; lng: number } | null = null;

export interface FillReply {
	covered: boolean;
	overture: number;
	osm: number;
	written: number;
	failed: string[];
}

/** Load the places around a point into the gazetteer (owner only). */
export async function fillAround(point: { lat: number; lng: number }, force = false): Promise<FillReply> {
	const res = await fetch('/api/restaurants/gazetteer/fill', {
		method: 'POST',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ ...point, force }),
	});

	// SAFETY: our own route answers JSON; an error body is `{ error }` (src/lib/http.ts), and
	// a success body is a FillResult from src/lib/area-fill.ts, which FillReply mirrors.
	const body = (await res.json().catch(() => ({}))) as Partial<FillReply> & { error?: string };

	if (!res.ok) throw new Error(body.error ?? String(res.status));
	lastFill = point;

	// SAFETY: a 2xx from the fill route is a whole FillResult (see above).
	return body as FillReply;
}

/** The browser's idea of where you are, or null if it will not say. */
export function whereAmI(): Promise<{ lat: number; lng: number } | null> {
	return new Promise((resolve) => {
		if (!('geolocation' in navigator)) {
			resolve(null);

			return;
		}

		navigator.geolocation.getCurrentPosition(
			(p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
			() => resolve(null),
			{ enableHighAccuracy: true, timeout: 15_000, maximumAge: 60_000 },
		);
	});
}

/** "Loaded 212 places nearby." — the line a fill leaves behind. */
export function fillSummary(r: FillReply): string {
	if (r.covered) return 'Places here were already loaded.';
	const missed = r.failed.length > 0 ? ` (${r.failed.join(' and ')} did not answer)` : '';

	return `Loaded ${r.written} ${r.written === 1 ? 'place' : 'places'} nearby${missed}.`;
}
