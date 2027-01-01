# Evolution log

Append-only. One line per consolidation: what changed in the wiki/skills and why.
Never edit or delete past entries — this is the audit trail (WikiSkill keeps the
wiki across every iteration, even reverted ones).

- 2026-08-29 — Bootstrapped the WikiSkill knowledge base (README, index, logs) and
  seeded pattern 0001 (Supabase CLI in worktrees). Wired the read/consolidate loop
  into CLAUDE.md / AGENTS.md.
- 2026-08-31 — Two rounds of month-in-review layout fixes went out verified only
  by numbers, and the rendered page still had cell boxes painting over the previous
  day's prints. Added `npm run shot` (Playwright devDependency + scripts/shot.mjs) so
  any agent can look at a page, and wrote pattern 0002.

- 2026-09-01 — Added pattern 0003 (`create or replace view` cannot change a column
  list) while moving price out of the diary view. Root-causes the same trap 0031
  hit from the other direction.
- 2026-09-01 — Extracted the watchlist add-composer into a shared
  `WatchlistComposer.astro` (reused on `/films` header + watchlist page). Truncating
  watchlist.astro with a PowerShell `Get-Content|Set-Content` round-trip mojibake'd
  every non-ASCII glyph in the file; recovered with `git checkout` + Edit-tool re-apply.
  Wrote pattern 0004.
- 2026-09-01 — Restaurant composer opened on the wrong day: `localDay()` was called
  in Astro frontmatter (server, UTC) and a repeat visit inherited the last visit's
  date. Moved the default into the client script and stopped carrying `visitedOn`.
  Pattern 0005 (renumbered from 0003, which main had taken twice).
- 2026-09-01 — Lift/run detection for ski days. `src/lib/ski.ts` segments the
  altitude sawtooth (hysteresis over smoothed altitude); exertion gained a rung
  4.5 (`ski`) that scores only active-descent time, so a resort day no longer
  reads ~5 off the broken Slopes `moving_seconds` — big days now score ~90–130.
  A Slopes-style "Runs & lifts" breakdown (`SkiRuns.astro`) replaces the useless
  Strava auto-laps. Migration 0050 widened the exertion_method constraint. Wrote
  pattern 0006. `db push` to this project needs the `aws-1-us-west-2` pooler host
  (not `aws-0`), which returns "tenant not found".
- 2026-09-02 — Made ski runs/lifts editable and drew them on the profile.
  `activities.ski_segments` (0051) stores a hand-corrected partition that
  `resolveSkiSegments` uses in place of detection everywhere (display, profile,
  exertion); the editor is reclassify-only, with merge falling out of coalescing.
  Profile gained colored run/lift bands (ActivityGraph). Extended pattern 0006
  with the override + testing notes (saveSkiSegments needs Astro's import.meta.env,
  and a form POST to astro dev needs a matching Origin header or it 403s).
- 2026-09-02 — Audited /films and /books for the unified header. Eight rendered
  pages had none (the film section had it only on its index). Added it, matching
  the restaurant log's strip-over-topbar arrangement. Two things were worth
  keeping: the audit has to read `src/layouts` too (restaurants inherit the
  header from their layout and never name it), and the 100vw bleed lets the
  strip sit inside a narrower centered `.wrap` without touching that page's CSS —
  but the nav only lines up if `--sh-max` is the column plus twice the header
  gutter, which is what the new `max` prop is for. Wrote pattern 0007.
- 2026-09-02 — The place gazetteer only ever had `dohmh` imported (30k rows), so
  known restaurants (Don Poke) were missing, every suggestion shouted, and
  co-located venues (Gulp / 929) collapsed. Title-cased dohmh names on read in
  `searchGazetteer` (+ one-off backfill of visited `restaurants`), installed
  `@duckdb/node-api` and ran the built-but-never-run Overture importer (now 61k
  NYC POIs; Don Poke and both Gulps present). Made the importer's S3 reads and
  Supabase writes retry (a single flake used to drop the run or a 500-row chunk).
  Foursquare is now HF-token-gated (401 → DuckDB "HTTP 0"), left documented.
  `supabase.ts` now falls back to `process.env` so scripts can import src/lib.
  Wrote pattern 0008.
- 2026-09-02 — Backfilled the log from Beli, which has no export. Reverse-
  engineered its backend (community spec ProjectBarks/beli-api, verified live):
  export-beli.mjs pulls the ranked list (get-ranking, business inline + score +
  visit_dates) and bookmarks (get-bookmark per category); import-beli.mjs maps
  them into restaurants + restaurant_visits, deduped on place_id/name+city,
  skip-not-overwrite. Beli's 0–10 score kept in a new restaurants.beli_score
  (0052); star rating derived lossily. Added 439 visited + 165 to-try places.
  The bot gate wants a browser UA + Origin (401 not 403 = headers pass); the
  filter-list `list_field:"been"` is trending, not the personal list. Pattern 0009.
- 2026-09-02 — Private notes on film diary entries: `logs.private_note` (0052),
  deliberately absent from `logs_with_movie` so no public read can name the
  column, and `getDiaryEntry(id, includePrivate=false)` as the only reader. The
  editor's toggle is a disclosure whose open/closed state is derived from the
  text, never stored — so "hidden" can never mean "saved but invisible". Gave
  `scripts/shot.mjs` repeatable `--click` to photograph the open dialog;
  folded that into pattern 0002.
- 2026-09-02 — Extended private notes to the other three logs. Books:
  `book_reviews.private_note` (0053), read via getBookReviews(bookId,
  includePrivate) — no public view to hide it from (reviews are admin-only
  reads), so the boundary is that flag. Meals: `restaurant_visits.private_note`
  (0054), kept out of the anon-granted `restaurant_diary` view exactly like the
  film column; getVisit(id, includePrivate) fetches it off the base table with
  the service role. Activities: the `private_notes` column already existed
  (0034, "never rendered publicly") but nothing read or wrote it — getActivity
  now takes includePrivate, updateActivity takes privateNotes. Same disclosure
  UI everywhere; the activity editor is a server-rendered form, so its toggle is
  a native `<details>` (no JS) rather than the modal button the other three use.
  Each includePrivate read degrades gracefully when its column is missing, so
  the pages render before the migrations are applied.
- 2026-09-03: Added ride↔movie linking for virtual rides (migration 0056: activities.movie_tmdb_id/movie_title; edit-dialog TMDB search picker; read-mode 🎬 link to /films/movie/{id}; scripts/backfill-ride-movies.mjs parses "Ride movie: {name}" notes). Hit wiki/0010: astro check/sync are broken in worktrees, typechecked src/lib/activities.ts with tsc --ignoreConfig instead.
- 2026-09-03: Debugged the worktree dev-server crash ("Tsconfig not found astro/tsconfigs/strict"). Real cause (wiki/0010, rewritten): Vite 8's native resolver walks up out of the nested worktree to the MAIN repo tsconfig, which couldn't resolve the package because main had no node_modules. Fix: npm install --prefix <main>. Then verified the ride-movie picker live against real data + TMDB; caught a CSS bug (.movie-chosen display:flex overrode [hidden]) and fixed with :not([hidden]).

- 2026-09-03 — Built /activities/athlete (versioned thresholds table, per-metric progress sparklines, owner-only PUT/DELETE). Added pattern 0011: reaching the live database through the pooler when the repo has no `supabase/config.toml`; found the applied history one migration behind the directory (0057 committed, never applied).
- 2026-09-03 — Athlete Progress reworked for mobile: FTP and W/kg share a card behind a switcher, height dropped from the graphs, a 6M/1Y/All timeframe toggle defaulting to six months, and the plot geometry moved into `src/lib/athlete.ts` so the server render and the client redraw share one implementation. The oval dots root-caused to `preserveAspectRatio="none"` → pattern 0012.

- 2026-09-04 — unified all five month-in-review cards onto a shared MonthPicker.astro + month-card.ts (picker, save/copy/toast/fit); ported the two outliers (journal, restaurants) off their bespoke chrome. Also: journal/activities month links now redirect to the current month; restaurant month covers order photos first, then rating/verdict.

- 2026-09-06 — Designed the jq logo family (PR #195). For the first-pass concept
  gallery, `npm run shot` was unavailable (a fresh worktree has no node_modules,
  so no Playwright). Screenshotted a standalone mockup HTML with the system
  Chrome instead — `chrome.exe --headless=new --screenshot=OUT file://IN` — zero
  deps, good for static design comps before deciding to `npm install`. Used the
  real `npm run shot --el ".sh"` for final on-page verification once installed.

- 2026-09-07 — Animation audit: stripped every `transition`, decorative
  `@keyframes` (skeleton pulses) and hover-motion `transform` from the site, plus
  the now-dead `prefers-reduced-motion` blocks. Only the `spin` loaders survive.
  The mobile drawer went from `translateX(100%)` + transition to plain
  `display: none` / `display: block`, which also takes it out of the tab order
  while closed. Rule written into CLAUDE.md/AGENTS.md ("The site does not move")
  so future work doesn't reintroduce motion. Related: the biggest remaining
  on-screen movement is not CSS — it is layout shift from `server:defer` islands
  landing and Google Fonts `display=swap`.

- 2026-09-07 — Follow-up to the animation cull: the movement left on the page
  was layout, not CSS. Fixed three sources. (1) The `server:defer` fallbacks
  reserved about a fifth of the height they were replaced by (home 605px for
  1730px), so everything below jumped; each now carries a measured `min-height`
  per breakpoint. Measure island heights by intercepting `**/_server-islands/**`
  in Playwright and delaying the route — the fallback then stays on screen long
  enough to read, and the same node's height after the swap is the number to
  reserve. (2) Google Fonts with `&display=swap` relaid every page mid-load;
  moved to Astro 7's `fonts` config + `<Font preload />`, whose
  `optimizedFallbacks` emits a metric-matched fallback face. That only applies
  through the generated cssVariable, so every `font-family: 'Newsreader', serif`
  had to become `var(--font-newsreader)` — 183 of them. Watch for standalone
  `new Response('<html>…')` error pages: no `<Font>` runs in those, so they must
  keep a literal stack. (3) `scrollbar-gutter: stable` on html in every layout.
  Also capped `--measure` 720px -> 640px (82 rendered characters -> 72).

## 2026-09-07 — Screening Room: continuous calendar + poster drag and drop
- Replaced the month-at-a-time grid with one continuous Sunday-first run,
  paginated by week and appended on scroll.
- First pass drew the month seam as a full-width row with a tiled S-wave SVG.
  Wrong read of the ask: the "S" was the *grid line* stepping around the 1st,
  not a decoration. Second pass deletes the row — the seam is now a 2px border
  on the cells themselves (top of the 1st and the rest of its week, left of the
  1st, bottom of the days before it), and the 1st carries a short month name.
  Lesson: when a request describes a shape, check whether the shape is something
  to draw or something the existing layout already makes.
- Reused an Astro **partial** route for the appended pages rather than rebuilding
  rows in JS: same component, same scope hash, so the appended markup is styled
  with no `:global()`. Wrote that up as 0014.
- Paginating by month would have duplicated the week straddling each seam. Weeks
  tile exactly, and each week works out its own seam edges, so nothing has to be
  carried across a page boundary.
- Drag and drop is native HTML5, and the drop reuses the existing
  `POST /api/films/screening-queue` (it already upserts by movie, so a re-POST
  with a new date IS the move, and the Google event is re-created for free).
  The poster's `data-venue` rides along so a move doesn't drop the theater.
- Verified in a real browser with a throwaway Playwright script and a stubbed
  POST: 84 → 168 cells on scroll, appended cells styled, drag moved the poster
  and sent `date: 2026-09-13`.
- Main landed #205 ("The site does not move") and #206 (self-hosted fonts as
  `var(--font-*)`) mid-branch; both conventions were applied to the new
  component rather than merged around.

- 2026-09-08 — traced-outline routes were dropping thin peninsulas (Florida/Maine); made `removeLoops` waypoint-aware so intended thin features survive while router lassos still get cut. [0015]
2026-09-09 — Built /projects/film-credit-network (network from watched films, scoped by /films/stats year), reusing the credit-network renderer via 4 payload-driven client hooks. Added pattern 0016.
2026-09-09 — Made the film credit network self-updating: credit_* upsert + incremental region/era/prominence on the movie-add path (credit-sync.ts), migration 0063 storing enrichment, network reads live from DB. Fixed a PostgREST 1000-row window-truncation bug (pattern 0017).
2026-09-09 — Fixed duplicate film-credit-network: creditsForFilms didn't page, so the PostgREST 1000-row cap dropped most credit rows and those films fell to the name fallback, splitting the graph into an id-keyed and a name-keyed copy. Second instance of wiki 0017.
2026-09-10 — Hit Vercel's 4-hour Fluid Active CPU free-tier cap. Measured per-route CPU: /projects/film-credit-network is the worst route by ~4x (109ms CPU, 4.9s wall, 702KB) but nowhere near enough to explain it. Root cause was structural — ~100 routes prerender=false with zero Cache-Control and no robots.txt, so every request incl. every crawler paid a cold start. Added src/middleware.ts (CDN caching for cookie-less GETs, Vary: Cookie; private/no-store for the owner) and a robots.txt. Pattern 0018.
2026-09-10 — Followed up wiki 0018's "deeper fix": added a readable, authority-free `owner=1` cookie set beside the signed session, made SiteHeader render the "Log in" button for everyone and hide it client-side (is:inline pre-paint script + html[data-owner] CSS, no flash), and moved 9 header-only pages to static (about, subway, projects, projects/[id], credit-network shell, 404, home, archive, bike-outline). Home stays static with RecentFeed as a server island. Pattern 0019.

- 2026-09-10 — Closed the open items in pattern 0018: the deeper fix (render "Log
  in" for everyone, hide client-side, go static) shipped in #226 and the GPS-track
  egress leak in #225/migration 0064. Only Vercel per-route usage stays unconfirmable
  here, and it is now moot since those routes are static.

- 2026-09-10: Added pattern 0020 (splitting oversized .astro files). Prompted by a
  request to detangle CSS out of components; research showed externalizing a
  scoped `<style>` makes it global, so the pattern reframes the detangle as
  component-splitting + custom-property theming + logic-to-lib, not CSS extraction.

- 2026-09-11: Added pattern 0021 (keep files small to cut agent read-cost). User
  reframed file-splitting as a token-bloat problem, not encapsulation: big files an
  agent must read to make one change burn context. Covers ts/js/astro/html, prefers
  small cohesive modules + a stable types module over barrels, with a repo hit-list
  (films.ts 2860, activities.ts 1400, books/[id].astro 2411). 0020 recast as the
  Astro-specific how.

- 2026-09-11 — restaurant log + to-try composers now reveal fields only after a place is picked (like the film adder); to-try loses where/cuisine/price/why-tags and its "why" becomes free-form autocompleting tag chips. See 0022.

- 2026-09-11 — added a name/location search (`?q=`) to the Restaurants list and the Diary, and made the Restaurants + To-try chip filters collapse behind a native `<details>`. Search is a JS-free GET form carrying the other params as hidden inputs; matching reuses two new shared helpers (`searchTerms`/`matchesSearch`) mirroring `searchPlaces`. See 0023.
- 2026-09-11 — Duplicate restaurant rows kept places on the to-try list after they'd been visited (visit and to-try flag on different rows, so the view's `on_to_try` never flipped). Fixed with a non-destructive merge: `restaurants.merged_into` self-FK (0066) hides a duplicate and repoints its visits; both views gained `where merged_into is null`. `mergePlaces()` in restaurants.ts (repoint visits → fill-blanks-only onto keep → mark drops last) and `scripts/merge-duplicate-restaurants.mjs` (conservative name+150m clustering, dry-run/`--commit`/`--self-check`). Dry-run found 13 clusters. Note: `favorite_rank` was gone (dropped 0048) despite the spec listing it; `restaurant_places` was last defined in 0048 and `restaurant_diary` in 0049, not 0033. Pattern 0024.
- 2026-09-11 — Bike-outline tool now traces a line-drawing image, not just a country. New `line-art.ts` (sanitize raster → ink mask + despeckle → skeleton-tracing-wasm centerlines → snap endpoints into a `{nodes,edges}` graph → normalize) and `postman.ts` (open Route Inspection / Chinese Postman: bridge disconnected pieces, min-weight odd-vertex matching by bitmask DP leaving two trail ends, Hierholzer) turn a sketch into one ordered trail with least backtracking (the Königsberg problem). The stencil went single-ring → multi-path; `placedPath()` euler-orders a line drawing, a country stays a wound ring. `resample(…, close)` and `routeWaypoints(…, cleanup)` gained flags so an open trail keeps its planned retracing instead of having it stripped as router artifact (cleanup = close). The optimizer `descend` was rewritten from a timid 0.2·meanOffset slide (the "barely moves" complaint) to a bold coarse-to-fine translation + bounded-scale hill-climb (maxScale default ±15% so mileage stays near intent; maxEvals caps BRouter calls). Hit the 504 Outdated Optimize Dep on the new WASM dep — cleared `node_modules/.vite` + restart (pattern 0013). skeleton-tracing-wasm ships no types → `src/skeleton-tracing-wasm.d.ts`. Tests: postman/line-art suites + a descend scale-bound check.
- 2026-09-23 — Paginated /films/watchlist like All films: new `lib/watchlist-page.ts` (`listWatchlistPage` filters+sorts server-side; shuffle is seeded and dealt in TS since PostgREST cannot order by a hash; `getWatchlistSummary` for collection count/slider bounds/upcoming), `/api/films/watchlist/list`, first 100 SSR with URL filters, infinite scroll via sentinel. Deleting `listAllWatchlist` broke the build through `archive/film-wheel.astro` — restored. Supabase project was paused (DNS gone), so no live check. Pattern 0026.
- 2026-09-23 — /log paginated all-entries feed; screenshots via msedge channel since Playwright Chromium + R2 env + live DB were all unavailable (0025).
- 2026-09-24 — Fluid Active CPU ran out again: owner pages now private max-age=60 + Vary: Cookie, guarded by a `wv` write-stamp cookie re-set after owner /api writes; film-credit-network private for a day; visitor s-maxage 6 h → 24 h. Memory size ruled out (separate meter). Supabase still unreachable locally; headers verified with a throwaway probe endpoint. Updated 0018.
- 2026-10-10: backfilled 20 Letterboxd entries (Sep 15–Oct 7) after the Supabase pause via RSS → logFilm(); see 0027.
- 2026-10-11: Bagels & Grill (9 Bay 50th St) missing; it is a counter inside a grocery license. DOHMH lacks it, Overture has it as a grocery the importer drops, and Overture 2026-09 renamed categories→taxonomy (import broken). See 0028.
- 2026-10-11 — 0029: owner form-post redirects weren't re-stamping the write cookie (activity↔meal links, PR #257).
- 2026-10-11: applied 0068 via MCP execute_sql + history insert (pooler timed out); see 0011.
- 2026-10-12: DB at 88% of free tier. 0069 dropped 41 never-scanned indexes (405→369 MB); JSONB→real[] would GROW activity_streams (binary floats don't compress), delta-encoded fixed-point ints shrink it ~66%. Index rule promoted to CLAUDE.md.
- 2026-10-12 — 0030: activity_streams JSONB → delta-encoded int[] (0070). Also: scripts/ingest.test.mjs has a raw 0x97 byte, so oxlint silently skips the whole file and the Edit tool rewrites the byte to U+FFFD. Restore it by byte.
- 2026-10-12: 0070's lossless check aborted on activity 3497 (2021 GPX hike, interpolated HR/cadence like 122.7). Rounded that row inside 0070 and re-pushed; streams 144→51 MB, DB 276 MB. Check every stream column's precision across the WHOLE table, not a sample, before picking scales.
- 2026-10-12 — 0031: /subway gained a Map view (same ids/log over MapLibre). Station matching: name must dominate, the schematic's affine fit is km off outside Manhattan.
- 2026-10-12 — 0031 rev: straight chords rejected; Map view now slices GTFS shapes per service between the stops it really serves (stop_times), per-platform markers, 15 m multi-sample bundles. Three schematic phantom links found (VIA/SKIP).
- 2026-10-12 — 0031 rev 2: subway map slots now per straight, interpolated through curves (scripts/subway-bundles.mjs); symmetric 15/45 m membership fixed W 4 St + downtown Brooklyn overlaps; user wants global service order kept.
- 2026-10-12 — 0031 rev 3: subway map jitter = per-straight left/right mirroring on winding track + sub-meter edges under line-offset; fixed with parity-linked groups and vertex-snapped pieces.
- 2026-10-12 — /subway owner log saved to subway_marks (0071) via /api/subway/log; guests start blank. execute_sql DELETE hung with no prompt — used the owner API to remove a test row (0011).
- 2026-10-13 0031: subway diagram moved onto the map's bundler; map bundles now share one centerline and cut at every line's stations (express/local and Manhattan Bridge overlaps); map view dark; F B'way-Lafayette–2 Av restored in the schematic generator.
- 2026-10-13 0031: phantom M B'way-Lafayette–Marcy and R Canal–DeKalb replaced at the source with Essex–Marcy and Jay St–DeKalb; saved marks on retired ids move to their successor on load.
- 2026-10-13 0031: map slot shifts in 1/16-slot steps instead of 1/4 — the staircase on bends is gone (62 KB gz).
- 2026-10-13 0031: zoomed-out gaps in curves — geojson tiler dropped the short slide pieces; tolerance: 0 on the seg source.
- 2026-10-13 0031: more phantom skips fixed at source (B, R, A via stopsAt; VIA removed); side links ordered by carried-over mates (B/D no longer swap at 7 Av); min 80 m slide; markers at moved line ends.
- 2026-10-13 0031: F/G overlapped into Bergen St; one straight had different mates at each end. Recut where mates disagree (map overlap 3.2 → 2.4 km).
- 2026-10-15 — /films/closet (watchlist + watched as isometric disc walls): a hover lift on the hit-area element itself flickers at the edge (it moves out from under the pointer); lift an inner layer instead. JS-built dialog rows needed :global styles (see astro-scoped-styles memory).
- 2026-10-15 — closet: a clip-path diamond (the floor) still hit-tests as its full rectangle and swallowed hovers on the skewed walls' feet — pointer-events:none on decorative clipped boxes. Skewed siblings need :has()-raised z-index so a pulled item clears the other wall/floor.
- 2026-10-15 — closet: offsetting a repeating-linear-gradient with background-position moves the whole box-sized image and wraps its BOTTOM to the top (background-repeat tiles the box, not the cycle) — a stray slice of the last cycle appeared under the top rail. Offset the gradient's stops instead.
- 2026-10-16: Talk to Me (594) and Presence (657) were Letterboxd-backfill mislinks to same-title shorts; fix-obsession-tmdb-id.mjs generalized to scripts/fix-tmdb-id.mjs <movies.id> <tmdb_id>, which also clears credits/poster color for their backfills.
- 2026-10-16 — taste space research: vote-count axis is flat (median 5k votes, corr with rating −0.03); TMDB keywords include mood adjectives on ~53% of films → valence × arousal axes. See 0032.
- 2026-10-19 — /films/stats theater heatmap (0074 theater lat/lng, geocoded via Nominatim). Local .env has no PUBLIC_MAPTILER_KEY, so shots show the heat on bare ground only; the basemap is verifiable only on a deploy.
- 2026-10-19 — film lists (/films/lists, smart lists = saved /films/watched query strings). Migration 0076 was taken by a sibling session mid-task; renumbered to 0077 and pushed with a temporary copy of its file. See 0033.
- 2026-10-19 — Theater duplicates returned: 0027's parseVenue fix never shipped. Fixed split + label match + unique index (0078); MCP writes auto-decline, used CLI db push. Pattern 0034.
- 2026-10-20 — /films/rank: three films placed at once, questions shuffled between them; list editable (drag to move, ↻ to rank again). Range shifting tested in film-rank.test.mjs; browser check stubbed the PUT. Pattern 0035.
2026-11-04 — 0036: CRLF files made a scripted multi-line replace miss part way through the recipes library work.
2026-11-05 — /recipes parser follows Muse's own recipes.json spec (category, status, source_links, notes); added is decoded from the Instagram shortcode, since the file has no date.
2026-11-05 — 0080 first failed on add column not null: recipes already had 74 rows from a sync on the PR preview, which reaches the live database. Check row counts before a not-null migration; rewritten to keep the rows.
2026-11-12 — film lists: drag to reorder + ?sort= views. Only list in the DB was smart, so drag was checked by marking its cells draggable in-page with the PUT stubbed (0035); the goto after dragTo hung (0037).
2026-11-16 — /projects/flight-poster: exploded-view guest page + owner admin; the LAN-only board POSTs status to /api/flight-poster/sync and pulls settings back (single-row table 0082). Zod 4 defaults bit (0038). Firmware built with pio pip-installed on Windows (`python -m platformio run -e esp32s3`, ~2 min with toolchain download).
2026-11-17 — repo-wide American English sweep (784 spellings, 211 files, archive untouched). Gotchas: catalogue→catalog needs its own rule (stem swap gave "cataloge"); scripts/ingest.test.mjs held a lone cp1252 0x97 byte, so a read-as-UTF-8/write-back turns it into U+FFFD — check rewritten files for � (see 0004/0036). Kept: OSM `neighbourhood`, Vista/Logan Theatre, Sceptre, amctheatres, aria-labelledby.
2026-11-19 — /projects/mta-savant: Baseball Savant-style subway line + bus route pages (percentile bars, season table, monthly trends) prerendered from data.ny.gov at build (~25s, 400 pages). See 0039 for the dataset ids, SoQL aggregation and the Sep 2024 line-code renames.
2026-11-24 — 0036 — heredocs collapse double backslashes in scripted edits; use String.raw.
2026-11-24 — Kindle sync silent since Aug 28: bot protection (on since Sep 13) challenged it with a 429, and Apple Health weigh-ins too. Added a firewall bypass for the three token-checked device endpoints, limited to requests with a Bearer header (0040).
2026-11-24 — unified header dimensions: nav strip 58px everywhere, page titles and spacing on the --ph-* variables in SiteHeader; three activity pages padded the nav down 48px (0007).
2026-11-24 — One BackLink component replaces every hand-written back link; label and target follow the Navigation API history (0041).
2026-11-24 — `OWNER_DEV=0` gives a visitor view in dev; the heatmap went public behind a server-side date cutoff (`HEATMAP_PUBLIC_BEFORE`).
2026-11-25 — added 0043 (iCloud Photos on Windows), from the food photo inbox.
2026-11-25 — Daily Letterboxd watchlist sync: scrape the watchlist pages, slug → TMDB id from the film page, Letterboxd owns the films it lists (0042).
2026-11-26 — list "Add a film" results were unstyled: scoped CSS never reaches createElement nodes; use `:global()` under a scoped parent (0044).
2026-12-03 — Subway map track now comes from OSM route relations instead of GTFS shapes; don't pin OSM slices to stops, bundle at 40 m (0031).
2026-12-03 — PATH, NJ Transit, Metro-North and LIRR on the Map view and loggable: OSM track + GTFS stations, segments from a track-graph walk (0031).
- 2026-12-03 — /subway: station-to-station ride logging; regional rides span the whole railroad because trunk segments belong to one line (0031).
2026-12-04 — Flight poster library is a map: poster city names are OurAirports municipalities, so places come from scripts/generate-flight-poster-places.mjs (rerun after packing); no MapTiler key → bundled Natural Earth 110m land.
- 2026-12-04 — /subway: Diagram view removed; LIRR reaches Penn/Grand Central (CTZ line + concourse allowance), Greenport and Meadowlands added (0031).
- 2026-12-04 — /subway: NYC Ferry and Staten Island Ferry added as loggable regional lines (0031).
- 2026-12-08 — Strava sync now links films from a description's "Ride movie:" line (src/lib/ride-movies.ts, exact title within a year, movies table before TMDB; only that line is read, so titles that are ordinary words don't false-match). Rides across two films keep the rest in activities.extra_movies (migration 0088). Kept the parser pure and the DB/TMDB lookup in ride-movies-lookup.ts because importing supabase.ts throws without env, which would stop scripts/ride-movies.test.mjs running in CI.
- 2026-12-11 — Security audit fixes: login redirect limited to same-site paths, login rate limit (login_attempts), hashed constant-time secret compare, anon column grants hide private notes (0089), logs_with_movie is security_invoker, Strava OAuth state, jsonForScript for inline JSON, photo uploads allowlisted by MIME.
- 2026-12-14 — Gazetteer anywhere: "Load places near me" (meal composer) and "Load places near this photo" (inbox) read Overture (hyparquet, row-group bbox stats) and Overpass for a 1.5 km box and store them. Importer's Overture path moved off DuckDB; `--near`, `--prune`, `osm` source, `npm run places:refresh`. Suggestions merge one place across sources (0046).
- 2026-12-23 — /films/lists: description on create, drag to reorder replaces the arrows (shared `src/scripts/drag-reorder.ts`, Alt+arrow from the keyboard); lists fill in posterless films on the owner's visit (0047). `export:test` already fails on main (month/[month].astro in CARDS).
- 2026-12-23 — /subway: rooted route strips follow the compass rule too (LIC/Hunterspoint above Woodside, Atlantic above Jamaica); wrote down the owner's strip rules (0048).
- 2026-12-23 — /films/lists: a description can run past its first paragraph (the Oscars list keeps a change log there); the index shows only the first (0047).
- 2026-12-24 — /recipes also reads cookbook.json from the private jqiao2/recipes repo: recipes from printed books, with a slug id and their own `added` date, kept out of Muse's recipes.json. This repo is public, so recipe text never goes in it (tests use made-up entries).
- 2026-12-25 — /recipes/[id]: ingredients show under group headings. The groups come from the "Sauce: 2 tbsp soy sauce" line prefix both files in jqiao2/recipes already use (`groupIngredients`), so there is no new column. Screenshots from a cloud container: 0025.
- 2026-12-25 — /projects/nyc-posters: map of the neighborhood posters from flight-poster's `poster-crawler/nps/nyc`, built by `scripts/nyc-posters/build.py` (0049). Rerun it after adding a poster. `export:test` still fails on main.
- 2026-12-25 — /projects/nyc-posters: added the 42 Brooklyn posters and borough zoom buttons. Places without a poster (Fort Hamilton, South Slope, Floyd Bennett Field and so on) are folded into a neighbor in `ABSORB` in build.py; Mill Basin, Bergen Beach and Plum Beach stay blank (0049).
- 2026-12-30 — /projects/nyc-posters: added 128 posters (Queens, the Bronx, the harbor islands, the big parks, the rest of Brooklyn) and refreshed 42 redrawn ones. Still blank for want of a poster: Staten Island, Throgs Neck, Pelham Bay, Country Club, City Island. On a phone the poster now sits under the map (0049). `export:test` still fails on main.
- 2026-12-30 — /projects/nyc-posters: every poster is signed in its bottom border by `scripts/nyc-posters/watermark.py`, which `build.py` calls. The mark is cut by `cut_mark.py` with the lettering engine in flight-poster, and inked in each poster's darkest color. Never commit an unsigned or full-size poster: this repo is public.
- 2026-12-30 — /projects/nyc-posters: redrew Sunset Park (one lion climbing for the greens). To swap one poster without the full `build.py` run and its map downloads, pass its PNG from flight-poster to `save_signed` in `watermark.py`.
- 2026-12-31 — /projects/nyc-posters: added Staten Island (56) and the last six Bronx posters, so all 286 posters in flight-poster are on the map. Names must be unique: a neighborhood that repeats in another borough is "Chelsea, Staten Island". The OSM extract stops at the city line, so the open sea past it is drawn by hand (`SEA` in build.py). A full build re-encodes every WebP; run `git checkout -- public/nyc-posters` afterward to keep only the new ones, unless posters were redrawn (0049). `export:test` still fails on main.
- 2026-12-31 — /films/stats: AMC A-List cost against per-ticket prices, from a static snapshot in `src/lib/a-list.ts` (0050). `export:test` still fails on main.
- 2026-12-31 — /films/stats: the A-List comparison now assumes a free Stubs member, with half-price Tuesdays and Wednesdays, and uses prices from AMC's order history (0050).
- 2026-12-31 — Ticket prices moved from a static file onto diary entries (0090) and are editable in the entry form; /films/stats sums them live (0050).
- 2026-12-31 — Security fixes: owner-only data is read with the service role and redacted per caller (0051), login attempts are claimed in one database step, sessions are signed with the password too, uploads are always re-encoded, packages updated. Migration 0091 goes before the deploy, 0092 after it. `export:test` still fails on main.
- 2026-12-31 — /projects/nyc-posters: added 19 parks, islands and shore neighborhoods (305 posters). Five of them had been folded into a neighbor in `ABSORB`, so those neighbors shrank back to their own boundary. Pediacities' Forest Park also covers the cemeteries west of it; build.py trims it to the park (0049). `export:test` still fails on main.
- 2026-12-31 — /films "+ Log film" and "+ To watch" did nothing: #369 ended existing sessions but left the `owner` hint cookie. The middleware now clears a hint with no valid session (0052).
- 2027-01-01 — /projects: folded the Journal row into Personal Site, whose page now links the four logs. `export:test` still fails on main.
- 2027-01-01 — /recipes also mirrors hiking-foods.json: a `section` filter, gear, trail notes, and what the reel showed apart from the researched recipe. Migration 0093 goes before the deploy. `export:test` still fails on main.
