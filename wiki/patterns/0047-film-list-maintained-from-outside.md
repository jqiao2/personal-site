# 0047 — A film list kept up to date from outside the site

**Type:** strategy
**Applies when:** a job outside this repo has to fill or reorder a hand-picked film list, or insert `movies` rows without a TMDB key.

## Context
/films/lists/11 (2027 Oscars death race) follows odds computed elsewhere. The site's own
API needs the owner's cookie, bot protection answers 429 to machines (0040), and the job
has no TMDB access.

## Approach
- Write `film_list_items` straight to the database, in one statement: upsert positions, delete what dropped off. No deploy needed.
- For a film not in `movies`, insert only `tmdb_id`, `title`, `release_year` and `last_synced_at = '2000-01-01'`. `filmsOf` in `src/lib/film-lists.ts` calls `ensureMovieCached` for posterless films when the owner opens the list. The old date counts as stale, so TMDB fills in the poster, credits and dates.
- A new row left at the default `last_synced_at` (`now()`) looks fresh and stays posterless for 30 days.
- The job also keeps a change log in the list's description, after a blank line. `splitDescription` shows only the first paragraph on /films/lists and the rest, line breaks kept, on the list's page. Edit the description in place (`replace`, `regexp_replace`); rewriting it whole loses the log and the owner's wording.

## Seen
- 2026-12-23 — 37 films, 12 of them new to `movies`.
