// Searching the places we have imported, rather than asking the internet.
//
// See supabase/migrations/0032_place_sources.sql for why the gazetteer exists.
// This is the read side: what the composer calls while you type.
//
// EVERY ANSWER CARRIES ITS SOURCE, and that is not decoration. The suggestions
// in these dialogs come from four bodies with four different ideas of what is
// true: the health department knows every permitted kitchen in the five
// boroughs and calls one of them "SABOR LATINO SPANISH AMERICAN"; Overture and
// Foursquare know the name on the awning; OpenStreetMap knows whichever the
// last mapper typed. When two of them disagree — and on a Chinatown noodle shop
// they usually do — the only way to choose is to know who is speaking. So the
// source rides on the row and is shown on the row.
import {
	bboxAround,
	mergeSamePlaces,
	meters,
	normalize,
	SOURCE_LABELS,
	titleCaseName,
	type GazetteerHit,
	type MergedHit,
} from './place-match';
import { supabasePublic } from './supabase';

export {
	mergeSamePlaces,
	normalize,
	samePlace,
	SOURCE_LABELS,
	titleCaseName,
	type GazetteerHit,
	type MergedHit,
	type PlaceLike,
	type SourceKey,
} from './place-match';

/** Sources that store every name in block capitals. */
const SHOUTS = new Set<string>(['dohmh', 'nys']);

export interface GazetteerQuery {
	q: string;
	/** Rank by closeness to here, when the caller knows roughly where it is. */
	near?: { lat: number; lng: number } | null;
	limit?: number;
}

/**
 * Places matching `q`, best first.
 *
 * THE WORDS ARE MATCHED SEPARATELY, AND THE ADDRESS COUNTS. "Daily Provisions
 * Park" is how you say the one on Park Avenue out loud, and it is not the name
 * of anything — no row's name contains that string. So every word you type has
 * to appear SOMEWHERE on the row, in the name or in the address, rather than
 * the whole query having to sit inside the name. The words that name the place
 * find the four Daily Provisions; the word that names the street picks the one.
 *
 * FETCH WIDE, RANK HERE. The database can find the rows — a trigram index over
 * thirty thousand names answers in milliseconds — but "best" is a judgment
 * involving three things it would take a stored procedure to express: whether
 * the match is at the start of the name, how far away it is, and which source
 * said so. Sixty candidates is a small enough net to sort in memory and a wide
 * enough one that the right answer is in it.
 */
export async function searchGazetteer(query: GazetteerQuery): Promise<GazetteerHit[]> {
	const norm = normalize(query.q);

	if (norm.length < 2) return [];
	// Normalization leaves only A-Z, 0-9 and spaces, so no term can carry a
	// comma or a percent into the filter it is spliced into below.
	const terms = norm.split(' ').filter(Boolean).slice(0, 5);

	// One `.or()` per word, and PostgREST ANDs the parameters together: every
	// word on the row, each of them in either column.
	const near = query.near ?? null;

	const find = (box: [number, number, number, number] | null) => {
		let q = supabasePublic
			.from('place_sources')
			.select('id,source,name,lat,lng,address,locality,city,region,country,cuisines,phone,website');

		for (const t of terms) q = q.or(`name_norm.ilike.*${t}*,address.ilike.*${t}*`);

		if (box) q = q.gte('lng', box[0]).lte('lng', box[2]).gte('lat', box[1]).lte('lat', box[3]);

		return q.limit(90);
	};

	// NEAR A POINT, ASK TWICE. "Cafe" matches thousands of rows, and the first
	// ninety of them are all New York; ranking those by distance from Lisbon
	// would still offer Brooklyn. So when the caller knows where it is, the
	// same search also runs inside a few kilometers of there.
	const [anywhere, nearby] = await Promise.all([find(null), near ? find(bboxAround(near, 5000)) : null]);

	for (const r of [anywhere, nearby]) if (r?.error) throw new Error(r.error.message);

	// SAFETY: the select above names exactly these columns, so every row
	// PostgREST returns has this shape.
	const byId = new Map(
		[...(nearby?.data ?? []), ...(anywhere.data ?? [])].map((r) => [r.id, r as Omit<GazetteerHit, 'sourceLabel' | 'distance' | 'sources'>]),
	);

	const rows = [...byId.values()];

	/** How well the NAME alone answers the query — 0 is best. */
	const rankName = (name: string): number => {
		const n = normalize(name);

		if (n.startsWith(norm)) return 0;

		if (n.includes(norm)) return 1;

		return terms.every((t) => n.includes(t)) ? 2 : 3;
	};

	const merged = mergeSamePlaces(
		rows.map((r) => ({
			...r,
			// The health department and the state license list SHOUT; nobody else
			// does. Title-case their names, and only theirs, and only when they
			// really are all caps — so a source that cases its names is left alone.
			name: SHOUTS.has(r.source) && !/[a-z]/.test(r.name) ? titleCaseName(r.name) : r.name,
			sources: [r.source],
			sourceLabel: SOURCE_LABELS[r.source] ?? r.source,
			distance: near ? meters(near.lat, near.lng, r.lat, r.lng) : null,
		})),
	);

	// A merged place answers to every name its sources gave it: typing the
	// health department's "Sabor Latino Spanish American" still finds the row
	// that now shows Overture's "Sabor Latino".
	const rank = (h: MergedHit) => Math.min(...h.aliases.map(rankName));

	return merged
		.sort((a, b) => {
			// A name that STARTS with what you typed is what you meant; "Thai
			// Villa" should not sit under "Original Thai Villa Express" because
			// the latter happens to be nearer. Below that, a name holding the
			// whole query, then one holding all the words, then everything that
			// needed the address to match at all.
			if (rank(a) !== rank(b)) return rank(a) - rank(b);

			if (a.distance != null && b.distance != null && a.distance !== b.distance) {
				return a.distance - b.distance;
			}

			// More sources agreeing is a place more likely to exist.
			if (a.sources.length !== b.sources.length) return b.sources.length - a.sources.length;

			// Failing all that, the shorter name is the more likely subject: it is
			// the restaurant rather than the restaurant's third franchise.
			return a.name.length - b.name.length || a.name.localeCompare(b.name, 'en');
		})
		.slice(0, query.limit ?? 8)
		.map(({ aliases: _aliases, ...hit }) => hit);
}

/** What the composer stores when a suggestion is accepted. */
export function toPlaceFields(hit: GazetteerHit) {
	return {
		name: hit.name,
		neighborhood: hit.locality,
		city: hit.city ?? 'New York',
		stateRegion: hit.region,
		country: hit.country ?? 'US',
		lat: hit.lat,
		lng: hit.lng,
		cuisines: hit.cuisines,
		websiteUrl: hit.website,
	};
}
