// Telling whether two sources' rows are one place, and folding them together.
//
// Pure functions with no database client, so the browser can use them too
// (src/lib/place-lookup.ts drops a geocoder row that the gazetteer already
// offered). src/lib/gazetteer.ts re-exports all of it; import from there on the
// server.

/** The datasets a suggestion can come from, and what to call them on screen. */
export const SOURCE_LABELS = {
	dohmh: 'NYC health dept',
	nys: 'NY State license',
	overture: 'Overture',
	foursquare: 'Foursquare',
	osm: 'OpenStreetMap',
	/** Not a dataset: a place already in the log. */
	log: 'already logged',
} as const;

export type SourceKey = keyof typeof SOURCE_LABELS;

export interface GazetteerHit {
	id: number;
	/** The source whose name the row shows. */
	source: SourceKey;
	/**
	 * Every source that knows this place, when several did and the rows were
	 * merged into this one (see `mergeSamePlaces`). Always includes `source`.
	 */
	sources: SourceKey[];
	sourceLabel: string;
	name: string;
	lat: number;
	lng: number;
	address: string | null;
	locality: string | null;
	city: string | null;
	region: string | null;
	country: string | null;
	cuisines: string[];
	phone: string | null;
	website: string | null;
	/** Meters from the reference point, when one was given. */
	distance: number | null;
}

/**
 * The same normalization the imported names were stored under.
 *
 * It exists in three places — here, the importer, and `place_norm()` in the
 * database — and all three have to agree or a search finds nothing. The
 * database function is the one that matters; these two are for building queries
 * without a round trip.
 */
export function normalize(raw: string): string {
	return raw
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toUpperCase()
		.replace(/[^A-Z0-9]+/g, ' ')
		.trim();
}

/**
 * "SABOR LATINO SPANISH AMERICAN" → "Sabor Latino Spanish American".
 *
 * The health department stores every DBA in block capitals, which is how the
 * awning is spelled by nobody. The awning case cannot be recovered from all
 * caps — "IHOP" and "JG Melon" are lost the moment they are shouted — so this
 * is a title-case, the closest guess that is right far more often than it is
 * wrong: first letter of each word up, interior small words down. It runs only
 * on names that are actually all caps (see the guard in `searchGazetteer`), so
 * a source that already cases its names is never touched.
 */
const MINOR = new Set(['a', 'an', 'and', 'at', 'de', 'del', 'el', 'for', 'in', 'la', 'las', 'le', 'los', 'of', 'on', 'or', 'the', 'to', 'vs', 'with', 'y']);

/** Words a restaurant name keeps in capitals — an acronym is not a word. */
const KEEP = new Set(['ABC', 'BBQ', 'KBBQ', 'BYOB', 'NYC', 'DJ', 'II', 'III', 'IV']);

export function titleCaseName(raw: string): string {
	const words = raw.trim().split(/\s+/);

	return words
		.map((w, i) => {
			const upper = w.toUpperCase();

			if (KEEP.has(upper)) return upper;
			const lower = w.toLowerCase();

			// Small words stay down, except as the first or last word of the name.
			if (i > 0 && i < words.length - 1 && MINOR.has(lower)) return lower;

			// Only the first letter is raised: "WU'S" → "Wu's", not "Wu'S".
			return lower.replace(/[a-z]/, (c) => c.toUpperCase());
		})
		.join(' ');
}

const EARTH_M = 6371000;

export function meters(aLat: number, aLng: number, bLat: number, bLng: number): number {
	const toRad = (d: number) => (d * Math.PI) / 180;
	const dLat = toRad(bLat - aLat);
	const dLng = toRad(bLng - aLng);

	const h =
		Math.sin(dLat / 2) ** 2 +
		Math.cos(toRad(aLat)) * Math.cos(toRad(bLat)) * Math.sin(dLng / 2) ** 2;

	return 2 * EARTH_M * Math.asin(Math.sqrt(h));
}

// ---------------------------------------------------------------------------
// One place, several sources
// ---------------------------------------------------------------------------
//
// New York has three sources for most kitchens: the health department's
// permit, the state's license when there is one, and Overture's listing. Before
// this, a search for a corner pizzeria offered it three times, once per source,
// in three spellings. Now rows that are the same place become one suggestion
// that names every source behind it.
//
// THE TEST IS DELIBERATELY NARROW, because a wrong merge hides a real place:
//   - rows from DIFFERENT sources only. Two rows of one source are two records
//     that source keeps apart, such as two permits in one food hall.
//   - the same name within 150 m (the health department geocodes to the
//     building, Overture to the door, and those can sit a block apart on a big
//     lot); or the same phone number within 150 m;
//   - or one name inside the other ("Sabor Latino" in "Sabor Latino Spanish
//     American") within 50 m;
//   - and never when both rows have a street number and the numbers differ.
//     Win Son (159 Graham) and Win Son Bakery (164 Graham) are 30 m apart.

/** Which source's spelling to show, best first: the ones that case names. */
const NAME_ORDER: SourceKey[] = ['overture', 'foursquare', 'osm', 'nys', 'dohmh'];

/** Whose point and borough to keep: the city's own geocode, best first. */
const WHERE_ORDER: SourceKey[] = ['dohmh', 'nys', 'overture', 'foursquare', 'osm'];

/** Categories too generic to keep once a specific one is known. */
const GENERIC = new Set(['restaurant', 'food and drink', 'eat and drink', 'other']);

/** The fields `samePlace` reads. */
export interface PlaceLike {
	source: string;
	name: string;
	lat: number;
	lng: number;
	phone?: string | null;
	address?: string | null;
}

/** "95-35 40th Rd" → "95-35", "3009A Middletown Rd" → "3009". */
function houseNumber(raw: string | null | undefined): string | null {
	return (raw ?? '').trim().match(/^(\d+(?:-\d+)?)/)?.[1] ?? null;
}

/** Last ten digits: "+1 (718) 555-0100" and "7185550100" are one number. */
function phoneKey(raw: string | null | undefined): string | null {
	const digits = (raw ?? '').replace(/\D/g, '');

	return digits.length >= 7 ? digits.slice(-10) : null;
}

/** Whether `inner`'s words appear, in order and whole, inside `outer`'s. */
function wordsInside(inner: string, outer: string): boolean {
	return ` ${outer} `.includes(` ${inner} `);
}

/** Whether two rows from different sources describe one place. */
export function samePlace(a: PlaceLike, b: PlaceLike): boolean {
	if (a.source === b.source) return false;
	const d = meters(a.lat, a.lng, b.lat, b.lng);

	if (d > 150) return false;
	const ap = phoneKey(a.phone);

	// The same phone is the same business, whatever each source calls it.
	if (ap && ap === phoneKey(b.phone)) return true;
	const ah = houseNumber(a.address);
	const bh = houseNumber(b.address);

	if (ah && bh && ah !== bh) return false;
	const an = normalize(a.name);
	const bn = normalize(b.name);

	if (an === bn) return true;

	if (d > 50) return false;
	const [short, long] = an.length <= bn.length ? [an, bn] : [bn, an];

	// "Bake Shop" is inside a great many names; a containment has to carry
	// enough of a name to mean something.
	return short.length >= 5 && short.includes(' ') && wordsInside(short, long);
}

export type MergedHit = GazetteerHit & {
	/** Every name the merged rows carried, for matching what was typed. */
	aliases: string[];
};

function pick<T>(rows: GazetteerHit[], order: SourceKey[], get: (r: GazetteerHit) => T | null | undefined): T | null {
	for (const source of order) {
		for (const r of rows) {
			if (r.source !== source) continue;
			const v = get(r);

			if (v != null && v !== '') return v;
		}
	}

	return null;
}

/**
 * Fold rows that are the same place into one, keeping every source's name on
 * it. Order is kept: a merged row sits where its first member did.
 */
export function mergeSamePlaces(hits: GazetteerHit[]): MergedHit[] {
	const groups: GazetteerHit[][] = [];

	for (const h of hits) {
		// The nearest group that will have it, not the first: one row can match
		// two groups, and the closer match is the better one.
		let home: GazetteerHit[] | null = null;
		let homeD = Infinity;

		for (const g of groups) {
			if (g.some((m) => m.source === h.source)) continue;

			for (const m of g) {
				const d = meters(m.lat, m.lng, h.lat, h.lng);

				if (d < homeD && samePlace(m, h)) {
					home = g;
					homeD = d;
				}
			}
		}

		if (home) home.push(h);
		else groups.push([h]);
	}

	return groups.map((g): MergedHit => {
		if (g.length === 1) return { ...g[0], aliases: [g[0].name] };
		const lead = g.find((r) => r.source === pick(g, NAME_ORDER, (x) => x.source)) ?? g[0];
		const at = g.find((r) => r.source === pick(g, WHERE_ORDER, (x) => x.source)) ?? lead;

		const cuisines: string[] = [];

		for (const r of [at, ...g]) {
			for (const c of r.cuisines) {
				if (!cuisines.some((x) => x.toLowerCase() === c.toLowerCase())) cuisines.push(c);
			}
		}

		const specific = cuisines.filter((c) => !GENERIC.has(c.toLowerCase()));
		const sources = [...new Set(g.map((r) => r.source))].sort((a, b) => NAME_ORDER.indexOf(a) - NAME_ORDER.indexOf(b));

		return {
			...lead,
			lat: at.lat,
			lng: at.lng,
			distance: at.distance,
			address: pick(g, ['overture', 'foursquare', 'osm', 'dohmh', 'nys'], (r) => r.address),
			locality: pick(g, WHERE_ORDER, (r) => r.locality),
			city: pick(g, WHERE_ORDER, (r) => r.city),
			region: pick(g, WHERE_ORDER, (r) => r.region),
			country: pick(g, WHERE_ORDER, (r) => r.country),
			cuisines: (specific.length > 0 ? specific : cuisines).slice(0, 3),
			phone: pick(g, NAME_ORDER, (r) => r.phone),
			website: pick(g, NAME_ORDER, (r) => r.website),
			sources,
			sourceLabel: sources.map((s) => SOURCE_LABELS[s] ?? s).join(' · '),
			aliases: [...new Set(g.map((r) => r.name))],
		};
	});
}

/** West, south, east, north, in degrees. */
export type Box = [number, number, number, number];

/** A square-ish box `radiusM` out from a point on every side. */
export function bboxAround(point: { lat: number; lng: number }, radiusM: number): Box {
	const dLat = radiusM / 111_320;
	const dLng = radiusM / (111_320 * Math.max(0.01, Math.cos((point.lat * Math.PI) / 180)));

	return [point.lng - dLng, point.lat - dLat, point.lng + dLng, point.lat + dLat];
}
