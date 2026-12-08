-- A ride can span more than one film: "Ride movie: wrapping up Christmas in
-- Connecticut (1945) and A Girl Walks Home Alone at Night (2014)".
--
-- movie_tmdb_id / movie_title (0056) stay the first film, which is what the
-- editor's picker sets and every existing reader uses. Any further films go
-- here as [{"tmdb_id": 252171, "title": "A Girl Walks Home Alone at Night"}],
-- in the order the note names them. Null (not []) when there are none, so the
-- column costs nothing on the thousands of activities without a film.
alter table public.activities
	add column if not exists extra_movies jsonb;

comment on column public.activities.extra_movies is
	'Films watched during the ride after the first (movie_tmdb_id): [{tmdb_id, title}] in the order named. Null when there are none.';
