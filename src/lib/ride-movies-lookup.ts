// Where ride-movies.ts looks films up: the site's own `movies` table first
// (every film the owner has logged or watchlisted is there), then TMDB for a
// film the site hasn't seen yet. Both require an exact title within a year.
import { supabaseAdmin } from './supabase';
import { searchMovies, releaseYear } from './tmdb';
import { normalizeTitle, type MovieLookup } from './ride-movies';

const near = (a: number | null, b: number | null) => a == null || b == null || Math.abs(a - b) <= 1;

export const defaultLookup: MovieLookup = {
	async local(candidates, year) {
		let q = supabaseAdmin.from('movies').select('tmdb_id, title, release_year').not('tmdb_id', 'is', null);

		// The table is ~1.6k rows; a year window keeps the read small. With no
		// year there's no window, so it falls through to TMDB instead.
		if (year == null) return null;
		q = q.gte('release_year', year - 1).lte('release_year', year + 1);

		const { data, error } = await q;

		if (error || !data) return null;

		for (const c of candidates) {
			const want = normalizeTitle(c);
			const hit = data.find((r) => normalizeTitle(r.title as string) === want);

			if (hit) return { tmdb_id: hit.tmdb_id as number, title: hit.title as string, matched: c };
		}

		return null;
	},

	async tmdb(candidate, year) {
		const want = normalizeTitle(candidate);

		if (!want) return null;
		const page = await searchMovies(candidate);

		const hit = (page.results ?? []).find(
			(r) =>
				(normalizeTitle(r.title) === want ||
					normalizeTitle((r as { original_title?: string }).original_title ?? '') === want) &&
				near(releaseYear(r.release_date), year),
		);

		return hit ? { tmdb_id: hit.id, title: hit.title } : null;
	},
};

