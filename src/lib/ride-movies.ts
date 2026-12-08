// Read the "Ride movie: …" line out of an activity's notes and link the films
// it names (activities.movie_tmdb_id / movie_title, plus extra_movies for a
// second or third film — migrations 0056 and 0088).
//
// Runs on every new Strava activity (strava-sync.ts) and from the backfill
// script (scripts/backfill-ride-movies.mjs), so both read a note the same way.
//
// WHY ONLY THAT LINE, AND ONLY EXACT TITLES. A note is free text, and plenty of
// film titles are ordinary words ("Heat", "Alien", "Twins"). So nothing outside
// a line that starts "Ride movie:" is read, and a film is only linked when its
// title matches a real one exactly (case, accents and punctuation aside) within
// a year of the one written. "But it felt more like One Battle After Another
// (2025)" on the next line stays a sentence, not a link.
//
// The lookup (the site's `movies` table, then TMDB) lives in
// ride-movies-lookup.ts so this file stays pure and testable without a database.

export interface LinkedMovie {
	tmdb_id: number;
	title: string;
}

/** One film named on the line: the words before a "(YYYY)", as candidate
 *  titles longest first ("wrapping up Christmas in Connecticut", "up Christmas
 *  in Connecticut", "Christmas in Connecticut", …), so leading filler like
 *  "the end of" falls away until a real title is left. */
export interface FilmMention {
	candidates: string[];
	year: number | null;
	/** Where the mention sits on the line, so a fully-linked line can be dropped. */
	start: number;
	end: number;
}

const RIDE_MOVIE_LINE = /^\s*ride\s*movie\s*[:\-–]\s*/i;

const YEAR = /\(\s*((?:18|19|20)\d{2})\s*\)/g;

// Words between two films ("X (1945) and Y (2014)", "X (2007), then Y (2006)").
const JOINER = /^(?:[,;&+/]|and|then|plus|also|followed by)\s+/i;

/** The text after "Ride movie:" on its line, or null when there is no such line. */
export function rideMovieLine(notes: string | null | undefined): string | null {
	if (!notes) return null;

	for (const line of notes.split(/\r?\n/)) {
		if (RIDE_MOVIE_LINE.test(line)) return line.replace(RIDE_MOVIE_LINE, '').trim();
	}

	return null;
}

/** Fold a title for comparison: case, accents, curly quotes, "&", punctuation. */
export function normalizeTitle(s: string): string {
	return s
		.normalize('NFKD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/&/g, ' and ')
		.replace(/['’‘`]/g, '')
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
}

function candidatesFor(segment: string): string[] {
	let s = segment.trim();

	// Drop joiners left over from the previous film, repeatedly ("and also").
	for (let prev = ''; prev !== s; ) {
		prev = s;
		s = s.replace(JOINER, '').trim();
	}

	s = s.replace(/^[\s,;:.\-–—]+|[\s,;:.\-–—]+$/g, '');

	const words = s.split(/\s+/).filter(Boolean);
	const out: string[] = [];

	// Up to six leading words of filler ("the first half of", "wrapping up").
	for (let i = 0; i < words.length && i <= 6; i++) out.push(words.slice(i).join(' '));

	return out;
}

/** Every film named on the "Ride movie:" line. With a year in parentheses each
 *  "Title (YYYY)" is one film; with none, the whole line is one title. */
export function parseRideMovies(notes: string | null | undefined): FilmMention[] {
	const line = rideMovieLine(notes);

	if (!line) return [];

	const mentions: FilmMention[] = [];
	let from = 0;

	for (const m of line.matchAll(YEAR)) {
		const candidates = candidatesFor(line.slice(from, m.index));

		if (candidates.length) {
			mentions.push({ candidates, year: Number(m[1]), start: from, end: m.index + m[0].length });
		}

		from = m.index + m[0].length;
	}

	if (mentions.length === 0) {
		const title = line.replace(/[\s.!]+$/, '');

		if (title) mentions.push({ candidates: [title], year: null, start: 0, end: line.length });
	}

	return mentions;
}

/** Whether linking these films says everything the line said, so the line can
 *  go. "Harakiri (1962)" can; "wrapping up X (1945) and Y (2014)" keeps its
 *  words. `matched` is the candidate that resolved for each mention. */
export function lineFullyLinked(notes: string, mentions: FilmMention[], matched: (string | null)[]): boolean {
	const line = rideMovieLine(notes);

	if (!line || mentions.length === 0 || matched.some((m) => m == null)) return false;

	let rest = line;

	// Cut each mention out from the right so earlier offsets stay valid.
	for (let i = mentions.length - 1; i >= 0; i--) {
		const { start, end } = mentions[i];
		const segment = line.slice(start, end);
		const year = segment.match(/\(\s*\d{4}\s*\)\s*$/)?.[0] ?? '';
		const words = segment.slice(0, segment.length - year.length).trim();
		const title = matched[i] as string;

		// Only a mention that was nothing but its title (and joiner) goes.
		if (normalizeTitle(candidatesFor(words)[0] ?? '') !== normalizeTitle(title)) return false;
		rest = rest.slice(0, start) + ' ' + rest.slice(end);
	}

	return normalizeTitle(rest).replace(/\b(and|then|plus)\b/g, '').trim() === '';
}

/** Drop the "Ride movie: …" line once its films are linked. Mirrors the
 *  editor's save, which does the same when a film is picked by hand. */
export function stripRideMovieNote(notes: string): string | null {
	const out = notes
		.split(/\r?\n/)
		.filter((line) => !RIDE_MOVIE_LINE.test(line))
		.join('\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();

	return out || null;
}

export interface MovieLookup {
	/** Films already on the site, by exact (normalized) title within a year. */
	local(candidates: string[], year: number | null): Promise<(LinkedMovie & { matched: string }) | null>;
	/** TMDB search for one candidate title. */
	tmdb(candidate: string, year: number | null): Promise<LinkedMovie | null>;
}

export interface RideMovieLink {
	movies: LinkedMovie[];
	/** The notes to store: the line dropped when the links say it all. */
	notes: string | null;
}

/** Resolve the films on a note's "Ride movie:" line. Null when the line is
 *  missing or none of its films resolve, so the caller leaves the row alone. */
export async function linkRideMovies(
	notes: string | null | undefined,
	lookup: MovieLookup,
): Promise<RideMovieLink | null> {
	if (!notes) return null;
	const mentions = parseRideMovies(notes);

	if (mentions.length === 0) return null;

	const movies: LinkedMovie[] = [];
	const matched: (string | null)[] = [];

	for (const m of mentions) {
		let hit: (LinkedMovie & { matched?: string }) | null = await lookup.local(m.candidates, m.year);

		if (!hit) {
			for (const c of m.candidates) {
				const t = await lookup.tmdb(c, m.year);

				if (t) {
					hit = { ...t, matched: c };
					break;
				}
			}
		}

		matched.push(hit?.matched ?? null);

		if (hit && !movies.some((x) => x.tmdb_id === hit.tmdb_id)) {
			movies.push({ tmdb_id: hit.tmdb_id, title: hit.title });
		}
	}

	if (movies.length === 0) return null;

	return {
		movies,
		notes: lineFullyLinked(notes, mentions, matched) ? stripRideMovieNote(notes) : notes,
	};
}

/** The activity columns for a set of linked films: the first in movie_tmdb_id /
 *  movie_title (what the editor's picker sets), any more in extra_movies. */
export function movieColumns(movies: LinkedMovie[]): Record<string, unknown> {
	const [first, ...rest] = movies;

	return {
		movie_tmdb_id: first?.tmdb_id ?? null,
		movie_title: first?.title ?? null,
		// Only written when there is a second film, so a one-film ride still
		// saves on a database that hasn't had migration 0088.
		...(rest.length ? { extra_movies: rest } : {}),
	};
}
