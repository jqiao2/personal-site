# Wiki index

Catalog of accumulated patterns. Scan this before non-trivial work; open any whose
"applies when" matches. See `README.md` for the loop. Add a line here whenever you
add or update a pattern.

| # | Title | Type | Applies when |
|---|-------|------|--------------|
| [0001](patterns/0001-supabase-cli-in-worktrees.md) | Supabase CLI in git worktrees | failure-mode | running `supabase db push`/`link` from a worktree |
| [0002](patterns/0002-screenshot-the-page-yourself.md) | Screenshot the page yourself | strategy | changing anything visual — layout, a share card, a chart, a map |
| [0003](patterns/0003-view-columns-need-a-drop.md) | `create or replace view` cannot change a column list | failure-mode | a migration adds a table column behind a view, or removes a view column |
| [0004](patterns/0004-powershell-corrupts-utf8-files.md) | PowerShell corrupts UTF-8 files | failure-mode | rewriting/truncating a source file via PowerShell or shell text tools |
| [0005](patterns/0005-localday-in-frontmatter-is-utc.md) | `localDay()` in Astro frontmatter is UTC | failure-mode | defaulting a date field to "today" |
| [0006](patterns/0006-ski-lift-run-detection.md) | Segment a ski day into runs and lifts | strategy | ski/board exertion, run counts, or any climb/descent GPS track |
| [0007](patterns/0007-siteheader-full-bleed-and-column.md) | Placing SiteHeader on a page that centers its own column | strategy | adding the site header to a page, or auditing which pages have one |
| [0008](patterns/0008-gazetteer-only-had-dohmh.md) | The place gazetteer only ever had one of its four sources | failure-mode | a known restaurant is missing from suggestions, a suggestion is ALL CAPS, or co-located venues collapse into one |
| [0009](patterns/0009-beli-export-import.md) | Getting a Beli account's lists out, and into the log | strategy | exporting Beli data, or talking to a reverse-engineered app backend behind a bot gate |
| [0010](patterns/0010-astro-check-fails-in-worktrees.md) | Dev server/`astro check` fail in a worktree when MAIN has no `node_modules` | failure-mode | dev server or `astro sync` dies with "Tsconfig not found astro/tsconfigs/strict" in a `.claude/worktrees/*` checkout |
| [0011](patterns/0011-applying-a-migration-without-the-cli.md) | Applying a migration when there is no linked Supabase project | strategy | a migration must reach the live DB and `supabase link`/`db push` isn't available |
| [0012](patterns/0012-stretched-svg-turns-dots-into-ovals.md) | A stretched SVG turns every dot into an oval | failure-mode | an inline SVG chart is sized with `width: 100%` / `preserveAspectRatio="none"` |
| [0013](patterns/0013-vite-outdated-optimize-dep-after-new-shared-import.md) | Vite "504 Outdated Optimize Dep" after a new module imports a heavy dep | failure-mode | a new lib/component imports a pre-bundled dep mid-session and a `<script>` dynamic-imports it |
| [0014](patterns/0014-astro-partial-for-infinite-scroll.md) | Infinite scroll without a second renderer: an Astro partial | strategy | a page must append more server-rendered rows as you scroll |
| [0015](patterns/0015-route-cleanup-eats-thin-shape-features.md) | Route cleanup eats thin shape features (peninsulas) | failure-mode | a traced outline route drops Florida/Maine-style thin features the outline still shows |
| [0016](patterns/0016-screenshot-waits-for-networkidle-not-the-layout.md) | `npm run shot` fires at networkidle, before a client-settled graph paints | failure-mode | screenshotting a page whose content is drawn by a client-side layout/animation that starts after load |
| [0017](patterns/0017-postgrest-1000-row-cap-skews-windows.md) | PostgREST's 1000-row cap silently skews a percentile window | failure-mode | a Supabase query gathers a population to compute a statistic (percentile/median/mean) over, not a bounded list |
| [0018](patterns/0018-ssr-everywhere-has-no-cache-floor.md) | An all-SSR site has no floor under its compute bill | failure-mode | a Vercel compute limit is hit, or a route is made `prerender = false` for a reason unrelated to its data |
| [0019](patterns/0019-owner-hint-cookie-frees-static-pages.md) | A readable owner-hint cookie lets owner-aware pages go static | strategy | a page is `prerender = false` only so a server-rendered header can tell the owner from a visitor |
| [0020](patterns/0020-splitting-astro-files.md) | Splitting oversized `.astro` files (don't just extract the CSS) | strategy | an `.astro` file is large or duplicates a sibling's block, and you're editing it anyway |
| [0021](patterns/0021-small-files-cut-agent-read-cost.md) | Keep files small to cut agent read-cost (ts/js/astro/html) | strategy | an oversized lib module, page, or client script is being edited — deciding whether/how to split it |
| [0022](patterns/0022-reveal-after-select-clips-the-dropdown.md) | A reveal-after-select composer clips its own autocomplete dropdown | failure-mode | a modal shows only a search field and reveals the rest after a pick, and the field's dropdown is clipped to one row |
| [0023](patterns/0023-search-box-on-a-links-only-filter-page.md) | A search box on a "filters are links" page is a plain GET form | strategy | adding free-text search to a query-string-filtered page that must survive reload/share and keep other filters |
| [0024](patterns/0024-merge-duplicate-rows-via-self-fk.md) | Merge duplicate rows non-destructively via a self-FK | strategy | the same real thing is several rows in one table, a computed flag desyncs across them, or dedupe rows other tables reference |
| [0025](patterns/0025-shot-without-playwright-browser-or-r2.md) | `npm run shot` with no Playwright browser and no R2 env | failure-mode | shot says the Chromium executable is missing, or dev 500s on "R2_* is not set" in a worktree |
| [0026](patterns/0026-archive-imports-keep-lib-exports-alive.md) | The archive still imports from `src/lib` | failure-mode | deleting/renaming a lib export that seems unused outside the archive |
| [0027](patterns/0027-letterboxd-rss-catch-up.md) | Catching the film log up from Letterboxd RSS | strategy | films were logged on Letterboxd while the site could not take them |
| [0028](patterns/0028-gazetteer-misses-counters-inside-groceries.md) | The gazetteer misses food counters inside a grocery license | failure-mode | a real food place is missing from suggestions though DOHMH + Overture are imported; Overture import errors on `categories` |
| [0029](patterns/0029-form-post-redirect-skipped-write-stamp.md) | A form post that redirects skipped the owner's write stamp | failure-mode | an owner form post 303s back and the page shows stale data |
| [0030](patterns/0030-numeric-arrays-delta-encode-not-float.md) | Shrinking numeric arrays: delta-encode, don't switch to floats | strategy | a JSONB/array table of numeric series is eating the DB size cap |
| [0031](patterns/0031-schematic-to-geographic-subway.md) | Putting the schematic subway on real track | strategy | geocoding id-less schematic data, slicing OSM/GTFS track, or parallel lines via MapLibre `line-offset` |
| [0032](patterns/0032-tmdb-keywords-carry-a-mood-vocabulary.md) | TMDB keywords carry a mood vocabulary; vote count carries no taste | strategy | placing films on felt axes (tone/energy/mood) or refining the taste space |
| [0033](patterns/0033-parallel-sessions-race-for-a-migration-number.md) | Parallel sessions race for the next migration number | failure-mode | writing a migration while other sessions are open, or `db push` names one unknown recent remote version |
| [0034](patterns/0034-data-fix-migration-without-its-code-fix.md) | A data-fix migration shipped without the code fix it describes | failure-mode | duplicates a past migration cleaned up are back, or writing a migration that repairs data a bug made; MCP `execute_sql` writes rejected with no prompt |
| [0035](patterns/0035-stub-owner-writes-when-driving-dev.md) | Stub the owner's writes when driving a page in dev | strategy | clicking through an autosaving owner page with Playwright against the live DB |
| [0036](patterns/0036-crlf-breaks-scripted-string-edits.md) | Scripted string edits miss in CRLF files | failure-mode | editing source with a node/sed script, especially a multi-line match |
| [0037](patterns/0037-playwright-hangs-after-html5-drag.md) | Playwright navigation hangs after an HTML5 `dragTo` | failure-mode | driving native drag and drop with Playwright, then navigating |
| [0038](patterns/0038-zod-4-nested-defaults-need-prefault.md) | Zod 4: nested defaults need `.prefault({})`; coerce in a pipe needs `<string>` | failure-mode | an `astro/zod` schema fills a stored blob with defaults, or pipes form strings into `z.coerce.number()` |
| [0039](patterns/0039-mta-open-data-per-line-metrics.md) | MTA per-line metrics from data.ny.gov | strategy | pulling MTA subway/bus performance by line/route, or a line's history splits around Sep 2024 |
| [0040](patterns/0040-bot-protection-blocks-device-syncs.md) | Vercel bot protection blocks device syncs silently | failure-mode | a Kindle, Shortcut or board sync goes quiet, an endpoint answers 429, or adding a machine-to-machine endpoint |
| [0041](patterns/0041-navigation-api-for-the-previous-page.md) | The previous page comes from the Navigation API, not the referrer | strategy | adding a back link, or needing to know which page of ours came before this one |
| [0043](patterns/0043-icloud-photos-on-windows.md) | Reading the iCloud Photos folder on Windows | strategy | a script reads local iCloud photos, or a local job puts images on the site |
| [0044](patterns/0044-scoped-styles-skip-js-built-nodes.md) | Scoped styles skip elements a client script builds | failure-mode | a `<script>` builds elements with `createElement` and the component `<style>` targets them |
| [0042](patterns/0042-letterboxd-watchlist-scrape.md) | Reading a Letterboxd watchlist | strategy | syncing or importing a Letterboxd watchlist, or turning a Letterboxd film into a TMDB id |
| [0045](patterns/0045-anon-column-grants.md) | Anon reads go through column grants on logs and restaurant_visits | failure-mode | a migration adds a column to `logs` or `restaurant_visits`, or a visitor read fails with "permission denied for column" |
| [0046](patterns/0046-overture-on-demand-with-hyparquet.md) | Reading Overture for one area on demand, without DuckDB | strategy | loading places somewhere never imported, reading Overture from a function, or the same place showing once per source |
| [0047](patterns/0047-film-list-maintained-from-outside.md) | A film list kept up to date from outside the site | strategy | a job outside the repo fills a film list, or inserts `movies` rows without TMDB access |
| [0048](patterns/0048-subway-route-strip-rules.md) | How /subway's route strips are laid out | strategy | changing the /subway sidebar line diagrams, `subway-route-strip.ts`, or the regional rail data they draw |
| [0049](patterns/0049-self-hosted-maplibre-basemap.md) | A MapLibre map on our own GeoJSON, with no tiles or key | strategy | a map of one city needs its own look, must render in a cloud container, or needs neighborhood boundaries |
| [0050](patterns/0050-ticket-prices-from-order-emails.md) | Ticket prices come from order emails, matched to the film log | strategy | extending the A-List numbers on /films/stats, or pricing viewings from receipts |
| [0051](patterns/0051-owner-data-is-read-with-the-service-role.md) | Data with an owner-only part is read with the service role, then redacted | strategy | reading or exposing activities, visits, friends or the screening queue, or rebuilding one of their views |
| [0052](patterns/0052-owner-hint-outlives-the-session.md) | The owner hint can outlive the session | failure-mode | owner buttons show but do nothing, "Log in" is missing when signed out, or a change ends existing sessions |
