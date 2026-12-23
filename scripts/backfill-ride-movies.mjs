// Link activities to the films named on their "Ride movie: …" line.
//
// New Strava activities are linked as they sync (src/lib/strava-sync.ts); this
// catches up the ones stored before that, or whose film wasn't found then. It
// runs the same reader (src/lib/ride-movies.ts), so a backfilled ride and a
// synced one are linked by the same rules: only the "Ride movie:" line, only
// exact titles within a year, the site's `movies` table before TMDB.
//
// Scope: rows with no film linked yet (movie_tmdb_id is null) whose notes
// mention a ride movie. Idempotent: a linked row is skipped next time, and a
// note with no match is left alone to fix by hand in the editor.
//
// Usage (env supplies SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, TMDB_API_KEY):
//   npm run activities:ride-movies -- [--dry-run]

import { supabaseAdmin } from '../src/lib/supabase.ts';
import { linkRideMovies, movieColumns } from '../src/lib/ride-movies.ts';
import { defaultLookup } from '../src/lib/ride-movies-lookup.ts';

const DRY_RUN = process.argv.includes('--dry-run');

const { data: rows, error } = await supabaseAdmin
	.from('activities')
	.select('id, notes')
	.is('movie_tmdb_id', null)
	.is('deleted_at', null)
	.ilike('notes', '%ride%movie%');

if (error) throw error;

let linked = 0;
let missed = 0;

for (const r of rows) {
	const link = await linkRideMovies(r.notes, defaultLookup);

	if (!link) {
		console.log(`  #${r.id}: no film found in ${JSON.stringify(r.notes.split(/\r?\n/)[0])}`);
		missed++;
		continue;
	}

	console.log(`  #${r.id} → ${link.movies.map((m) => `${m.title} [${m.tmdb_id}]`).join(', ')}${link.notes === r.notes ? '' : '  (line dropped)'}`);
	linked++;

	if (DRY_RUN) continue;

	const { error: upErr } = await supabaseAdmin
		.from('activities')
		.update({ ...movieColumns(link.movies), notes: link.notes, updated_at: new Date().toISOString() })
		.eq('id', r.id);

	if (upErr) throw new Error(`#${r.id}: ${upErr.message}`);
}

console.log(`\n${DRY_RUN ? 'would link' : 'linked'}: ${linked}   no match: ${missed}`);
