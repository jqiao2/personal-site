// OpenStreetMap's places to eat, for one box, from Overpass.
//
// Overture already folds most of OSM in, so this is the second source, not the
// first: it is here for what a mapper added last month that Overture's monthly
// release has not picked up yet, and for the many small towns where a local
// mapper is more thorough than any company. ODbL: storable, with attribution,
// which the source label on every suggestion carries.
import { normalize } from './place-match';
import type { Box, SourceRow } from './overture';

/** Tried in order; the main instance turns requests away when it is busy. */
const ENDPOINTS = [
	'https://overpass-api.de/api/interpreter',
	'https://overpass.private.coffee/api/interpreter',
	'https://overpass.kumi.systems/api/interpreter',
];

/** Overpass answers 406 to a request without one. */
const USER_AGENT = 'jasonqiao.com restaurant log (https://jasonqiao.com)';

const AMENITY = 'restaurant|cafe|fast_food|bar|pub|biergarten|food_court|ice_cream';

const SHOP = 'bakery|deli|pastry|confectionery|coffee|tea';

interface Element {
	type: string;
	id: number;
	lat?: number;
	lon?: number;
	center?: { lat: number; lon: number };
	tags?: Record<string, string>;
}

/** "thai;noodle" → ["Thai", "Noodle"]. */
function cuisines(tags: Record<string, string>): string[] {
	const raw = tags.cuisine ? tags.cuisine.split(';') : [tags.amenity ?? tags.shop ?? ''];

	return raw
		.map((c) => c.replace(/_/g, ' ').trim())
		.filter(Boolean)
		.map((c) => c[0].toUpperCase() + c.slice(1))
		.slice(0, 3);
}

/** Every named place to eat or drink inside `box`. Throws only if no instance answers. */
export async function osmInBox(box: Box, timeoutMs = 10_000): Promise<SourceRow[]> {
	const [w, s, e, n] = box;
	const bbox = `${s},${w},${n},${e}`;

	const query =
		`[out:json][timeout:25];(` +
		`nwr["amenity"~"^(${AMENITY})$"]["name"](${bbox});` +
		`nwr["shop"~"^(${SHOP})$"]["name"](${bbox});` +
		`);out center tags;`;

	let lastError: Error | null = null;

	for (const endpoint of ENDPOINTS) {
		try {
			const res = await fetch(endpoint, {
				method: 'POST',
				headers: { 'user-agent': USER_AGENT, 'content-type': 'application/x-www-form-urlencoded' },
				body: `data=${encodeURIComponent(query)}`,
				signal: AbortSignal.timeout(timeoutMs),
			});

			if (!res.ok) throw new Error(`${new URL(endpoint).host} answered ${res.status}`);
			const text = await res.text();

			// A broken mirror answers 200 with an XHTML error page.
			if (!text.startsWith('{')) throw new Error(`${new URL(endpoint).host} answered with an error page`);
			// SAFETY: an `[out:json]` Overpass reply is `{ elements: [...] }`, each
			// element a node/way/relation with the optional fields Element lists.
			const { elements } = JSON.parse(text) as { elements: Element[] };

			return elements.flatMap((el): SourceRow[] => {
				const tags = el.tags ?? {};
				const lat = el.lat ?? el.center?.lat;
				const lng = el.lon ?? el.center?.lon;
				const name = tags.name?.trim();

				if (!name || lat == null || lng == null) return [];
				const street = [tags['addr:housenumber'], tags['addr:street']].filter(Boolean).join(' ');

				return [
					{
						source: 'osm',
						source_id: `${el.type}/${el.id}`,
						name,
						name_norm: normalize(name),
						lat,
						lng,
						address: street || null,
						locality: tags['addr:suburb'] ?? null,
						city: tags['addr:city'] ?? null,
						region: tags['addr:state'] ?? null,
						country: tags['addr:country'] ?? null,
						cuisines: cuisines(tags),
						phone: tags.phone ?? tags['contact:phone'] ?? null,
						website: tags.website ?? tags['contact:website'] ?? null,
					},
				];
			});
		} catch (err) {
			lastError = err instanceof Error ? err : new Error(String(err));
		}
	}

	throw lastError ?? new Error('no Overpass instance answered');
}
