// Reading "Ride movie: …" notes into film links (src/lib/ride-movies.ts).
// DB-free: the lookup is a stub standing in for the movies table and TMDB.
//
// Run: node --import ./scripts/ts-hook.mjs scripts/ride-movies.test.mjs

import assert from 'node:assert/strict';
import {
	parseRideMovies,
	linkRideMovies,
	normalizeTitle,
	movieColumns,
} from '../src/lib/ride-movies.ts';

// A tiny "movies table": title → [tmdb id, year].
const FILMS = {
	Harakiri: [14537, 1962],
	'Christmas in Connecticut': [13669, 1945],
	'A Girl Walks Home Alone at Night': [252171, 2014],
	"All the President's Men": [891, 1976],
	Zodiac: [1949, 2007],
	'Little Miss Sunshine': [773, 2006],
	'Blade Runner 2049': [335984, 2017],
	'Gone with the Wind': [770, 1939],
	'A Room with a View': [11257, 1986],
	'One Battle After Another': [1054867, 2025],
	Dune: [438631, 2021],
};


const lookup = {
	async local(candidates, year) {
		if (year == null) return null;

		for (const c of candidates) {
			for (const [title, [id, y]] of Object.entries(FILMS)) {
				if (normalizeTitle(title) === normalizeTitle(c) && Math.abs(y - year) <= 1) {
					return { tmdb_id: id, title, matched: c };
				}
			}
		}

		return null;
	},
	async tmdb(candidate, year) {
		const hit = Object.entries(FILMS).find(
			([t, [, y]]) => normalizeTitle(t) === normalizeTitle(candidate) && (year == null || Math.abs(y - year) <= 1),
		);

		return hit ? { tmdb_id: hit[1][0], title: hit[0] } : null;
	},
};

const link = (notes) => linkRideMovies(notes, lookup);

// The two examples that prompted this.
{
	const r = await link('Ride movie: Harakiri (1962)');
	assert.deepEqual(r.movies, [{ tmdb_id: 14537, title: 'Harakiri' }]);
	assert.equal(r.notes, null, 'a line that is only the film goes');
}

{
	const note =
		'Ride movie: wrapping up Christmas in Connecticut (1945) and A Girl Walks Home Alone at Night (2014)';
	const r = await link(note);
	assert.deepEqual(
		r.movies.map((m) => m.tmdb_id),
		[13669, 252171],
		'both films, in order',
	);
	assert.equal(r.notes, note, '"wrapping up" is the owner’s words, so the line stays');
	assert.deepEqual(movieColumns(r.movies), {
		movie_tmdb_id: 13669,
		movie_title: 'Christmas in Connecticut',
		extra_movies: [{ tmdb_id: 252171, title: 'A Girl Walks Home Alone at Night' }],
	});
}

// Filler before the title, curly apostrophes, a year off by one.
{
	const r = await link('Ride movie: the end of Zodiac (2007) and the beginning of Little Miss Sunshine (2006)\r\n\r\nPhone died');
	assert.deepEqual(r.movies.map((m) => m.tmdb_id), [1949, 773]);
}
assert.equal((await link('Ride movie: All the President’s Men (1976)')).movies[0].tmdb_id, 891);
assert.equal((await link('ride movie: a room with a view (1985)')).movies[0].tmdb_id, 11257);
assert.equal((await link('Ride movie: the first half of Gone with the Wind (1939)')).movies[0].tmdb_id, 770);

// Only the "Ride movie:" line is read — not a film named in passing elsewhere.
{
	const r = await link('Ride movie: Blade Runner 2049 (2017) cont\r\nBut it felt more like One Battle After Another (2025)');
	assert.deepEqual(r.movies.map((m) => m.tmdb_id), [335984]);
	assert.match(r.notes, /One Battle After Another/, 'trailing words keep the note');
}
assert.equal(await link('and I also started Body Double (1984)'), null, 'no Ride movie line, no link');
assert.equal(await link('One Battle After Another (2025)'), null);
assert.equal(await link('Heat check today'), null, 'common words never match');

// No year: the whole line is the title, matched exactly or not at all.
assert.equal((await link('Ride movie: Dune')).movies[0].tmdb_id, 438631);
assert.equal(await link('Ride movie: something with Dune in it'), null);

// A wrong year doesn't link.
assert.equal(await link('Ride movie: Harakiri (1980)'), null);

// The note keeps everything else when the line goes.
{
	const r = await link('Ride movie: Harakiri (1962)\n\nlegs were cooked');
	assert.equal(r.notes, 'legs were cooked');
}

// Parsing alone.
assert.deepEqual(parseRideMovies('no movie here'), []);
assert.equal(parseRideMovies('Ride Movie: X (1999) and Y (2001)').length, 2);

console.log('ride-movies: all assertions passed');
