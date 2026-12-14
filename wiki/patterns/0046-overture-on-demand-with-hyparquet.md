# Reading Overture for one area on demand, without DuckDB

**Type:** strategy · **Applies when:** the gazetteer needs places somewhere
that was never imported, a Vercel function has to read Overture, or an Overture
import is slow or needs `@duckdb/node-api`

## What works

Overture's places theme is 16 parquet files (~700 MB each, ~5.6M rows, ~500
row groups of ~11k rows). Rows are sorted spatially and every row group has
min/max statistics on `bbox.xmin`/`bbox.ymin`. So for a small box:

1. List the newest release from the bucket (`?list-type=2&prefix=release/&delimiter=/`).
2. Read the 16 footers in parallel with `hyparquet`'s `asyncBufferFromUrl` +
   `parquetMetadataAsync` (about 3 s total, cached per warm process).
3. Keep only row groups whose bbox statistics overlap; read just those with
   `parquetReadObjects({ rowStart, rowEnd, columns, compressors })` (zstd needs
   `hyparquet-compressors`).

A 3 km box around Cape May is 1 row group, about 4 s end to end, which fits a
request. The whole NYC box is 74 row groups, ~74k places, ~30 s, versus minutes
with DuckDB. Code: `src/lib/overture.ts`, used by both the importer and
`POST /api/restaurants/gazetteer/fill` ("Load places near me").

## Gotchas

- `addresses[0].region` is `US-NJ` in the 2026-11 release (older imports stored
  `CA`). Strip the country prefix.
- Filter `operating_status` to open/null and `taxonomy.hierarchy[0] ===
  'food_and_drink'` (see 0028).
- Overpass mirrors (`private.coffee`, `kumi.systems`) answer HTTP 200 with an
  XHTML error page when broken, and the cloud container can't reach
  overpass-api.de. Check the body starts with `{`. OSM is the second source in
  a fill, so its failure is reported, not fatal.

## Merging the same place across sources

Search used to offer one kitchen three times (dohmh, nys, overture).
`mergeSamePlaces` in `src/lib/place-match.ts` folds rows from DIFFERENT sources
when: same phone within 150 m; or same normalized name within 150 m; or one
name's words inside the other within 50 m. Differing street numbers veto every
rule except the phone: Win Son (159 Graham) and Win Son Bakery (164 Graham) are
30 m apart. The merged row shows Overture's cased name and the health
department's point and borough, and keeps every name as an alias for ranking.
