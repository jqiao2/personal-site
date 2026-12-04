# 0031 — Putting the schematic subway on real track

**Type:** strategy
**Applies when:** giving schematic-only data (no lat/lon, no stop ids) real geography, slicing GTFS shapes, or fanning parallel lines with MapLibre `line-offset`.

`scripts/generate-subway-geo.mjs` turns `subway-data.js` (the ArcGIS schematic)
into `subway-geo.js`: real track per segment, a marker per platform, and a
side-by-side slot per segment. Same station/segment ids, so the saved log works
in both views.

## Straight chords look bad — slice GTFS shapes instead
The first cut drew station-to-station chords; it was rejected on sight. MTA GTFS
`shapes.txt` has every service variant's drawn path. Slice the service's shape
between the projections of its two stops (pick the shortest valid slice; reject
slices > 2.5× the direct distance, which went round a loop). Douglas–Peucker at
2 m keeps curves in ~130 KB.

## Track comes from OpenStreetMap, not GTFS shapes (2026-12-03)
GTFS `shapes.txt` is a drawn approximation: under the East River, in Brooklyn
Heights and round 57 St it ran 30-65 m off the real tunnels, and one shape
stood in for all four tracks of a trunk. OSM's `route=subway` relations
(network `NYC Subway` / `Staten Island Railway`, one per service, direction
and variant, `ref` = the bullet; diamonds are `<6>`) list the surveyed rail
ways, local and express each their own. The generator chains a relation's
non-platform ways end to end (consecutive ways share a node; a hole starts a
new run, never a chord), maps the ref to the GTFS route id, and slices those
first, GTFS shapes only as fallback (0 used at the switch). Same idea as
anita.garden/noritetsu, which draws OSM ways directly.

- Overpass (`out geom`) is the default source, but overpass-api.de and
  Geofabrik reset connections from the cloud sandbox and both mirrors were
  down. BBBike's NewYork.osm.pbf worked: `scripts/subway-osm-from-pbf.py`
  (pyosmium) writes the same JSON, passed as `SUBWAY_OSM=`.
- **Don't pin OSM slices to the GTFS stop point.** A stop is a platform's
  center, 10-20 m off the rails; pinning kinked every line at every station.
  GTFS slices still pin (their shapes pass through the stop).
- **Bundle wider on real track.** Local and express rails sit 10-25 m apart
  (more round an island platform). With `SAME_TRACK` 15 the A/C and B/D fell
  into separate bundles on CPW and crossed at 59 St. The geo map passes
  `sameTrack: 40, merge: 45`; the diagram keeps 15/30.
- Where services really change track (the N from the express to the 60 St
  tunnel at 57 St–7 Av) the lines now show it; that is the data, not a bug.

## Regional rail (PATH, NJT, Metro-North, LIRR) — 2026-12-03
`scripts/generate-regional-rail.mjs` → `src/scripts/regional-rail.js`, logged in
the same `subway_marks` table (station ids `li:12`, segments `PJ|li:1|li:2`).
- OSM's commuter relations have almost no stop members (the LIRR Babylon
  relation lists one; Montauk none). Stations come from each railroad's GTFS
  instead (NJT rail is mirrored on files.mobilitydatabase.org mdb-509; NJT's own
  feed needs a login).
- OSM stop order is useless anyway ("<=>" relations list both directions,
  branches interleave). Segments come from the track graph: from each station,
  Dijkstra outward, stopping at the first other station on each path.
- A station must own **every rail node within ~150 m**, on all tracks. Snapped
  to one node of one track, the walk passed it on the parallel track and the
  Harlem line came out at 515 mi. Then redo each hop anchor-to-anchor through
  the two stations' zones, or lines stop 150 m short of their terminals.
- The same `sectionLines` bundler fans shared trunks (LIRR into Penn).

## Match each segment end to the stop that service *really* calls at
Name matching alone puts a schematic "Fulton St" or "Wall St" on another line's
platform, and the slice then starts 200 m off — stubs and gaps everywhere.
`stop_times` + `trips` give route → stops served. Per (station, service) pick the
nearest stop by `distance − 300·nameSim + (not served by this route ? 500 : 0)`.
The penalty must outweigh a complex's spread (~250 m at Fulton St) yet let a
renamed/rerouted service borrow a platform (the feed is *this week's* service:
the M was on 63 St, not 53 St). Pin both slice ends to the platform itself so
every service meeting there touches it. W and Z have stops but no shapes: borrow
the shape of any route serving both stops.

## The schematic has phantom links
Segments with no real track: 5 Bronx Park East–Morris Park (pure duplicate),
left off via `SKIP`. The generator prints every segment it can't find track for.

Replace a phantom at the source (generate-subway-data.mjs) when the real link
is missing, since the Diagram view draws it too (the map's old `VIA` stand-ins
are gone). Most skip a stop the service makes, so scan for them: any segment
whose polyline passes within 2 units of another station of the same service.
`stopsAt()` fixes that shape (B DeKalb–7 Av, R DeKalb–Union St, A 104 St–
Aqueduct). The others: the R's Canal
St–DeKalb (now Jay St–DeKalb), the M's B'way-Lafayette–Marcy Av that doubled
its Essex St link (now Essex–Marcy), the F's York St links (now
B'way-Lafayette–2 Av). A replaced id in the owner's saved log moves to its
successor on load (`RETIRED` in src/scripts/subway-marks.ts).
Also check the longest track/direct ratios — a 5 km R "segment" was the clue.

## Bundles: per straight, shift inside curves (`scripts/subway-bundles.mjs`)
A slot that is fixed per segment can only change at a station, as a hard sideways
step. Sampling every 10-20 m and smoothing worked but was noisy and heavy. What
stuck (the user's design): split each line into **straights and curves** (a run
of >4° vertices totaling ≥15°), give each straight one slot, and **interpolate
the slot through the curve** — the 2/5 slide together as they bend off the 3/4
at Franklin Av. At a station a service's two segments ease to the average of
their slots over ~80 m. Interpolated stretches are 1/16-slot constant pieces
(`line-offset` is per feature); pieces share the segment id, so feature-state
and clicks still treat them as one line.

- **Keep the global service order.** The user rejected re-ordering bundles to
  minimize crossings; slots are the rank by `SERVICES` order.
- **Shared = ≤15 m parallel, or ≤45 m truly parallel (|cos| > 0.97).** 15 m
  alone left side-by-side tunnels (2/3 vs 4/5 at Borough Hall, A/C/F vs R at Jay
  St) as separate bundles drawn over each other. 45 m with the loose angle pulled
  Broadway into the 7 Av bundle where it converges at ~25° above Times Sq.
- **Record membership from both sides.** If straight X sees service S alongside,
  the straights of S it saw count X back. One-sided detection left the A/C/E and
  B/D/F/M through W 4 St each thinking they had the track, overlapping.
- **Read left/right once per connected group, not per straight.** Against a
  fixed axis, a winding stretch (DeKalb Av → Atlantic Av) has straights on both
  sides of the axis's perpendicular; read per straight, each curve mirrored the
  B across the bundle and back (+2 → −2 → +0.5 → −1.5 in one segment). Read per
  same-bundle run, a run could vote opposite to the one before and the line
  crossed at the junction. Fix: union-find with parity linking (a) bundle mates,
  (b) a service's same-bundle straights through curves and stations, (c) across
  junctions — skipping any link that contradicts an earlier one — then one
  length-weighted vote per group. Debug by printing a segment's straights:
  `bundle off root` per straight shows a mirror (same bundle, sign flips) vs a
  real rank change (bundle changes, same root).
- **No tiny edges.** Rounding to 5 decimals (~0.85 m) plus cutting pieces at
  inserted points made 0-1 m edges whose direction is noise; `line-offset`
  shoved them sideways as stubs. Line coordinates keep 6 decimals and edges
  inside a piece are ≥ 2 m. Shifts were then drawn in quarter-slot steps, which
  read as a staircase on tight bends (~1.6 px per step at z16). `line-offset`
  is constant per feature, so the fix is steps well under a pixel: 1/16 slot,
  pieces ≥ 2 m, ends snapped to vertices within 1 m (3.7k pieces, 62 KB
  gzipped). The diagram has no such limit: SVG offsets per vertex (`smooth`).
  Short pieces need the GeoJSON source's `tolerance: 0`: by default the tiler
  simplifies per zoom and drops features tiny at that zoom, so zoomed out the
  curves went missing.
- Unridden lines use an **opaque faded color**, not `line-opacity`: translucent
  pieces darken where their round ends overlap, making the line look dotted.

- **Bundle mates share one centerline.** Slots fan out in pixels from each
  service's own track, so an express a few meters off its local (Lex 4/5 vs 6)
  or the B/D beside the N/Q on the Manhattan Bridge drew over each other close
  in. Each vertex moves to the weighted mean of its bundle mates' tracks (full
  within 30 m, none past 50 m, smoothed over ±60 m), ends at a station together.
- **Cut straights at every line's stations.** An express's straight with no
  stops (B/D 34 St–W 4 St) got one bundle for its whole length, including the
  A/C/E it only meets at the end, and sat half a slot off the F/M — interleaved,
  one thick band. Cutting it where the locals' stations sit gives bundle mates
  the same boundaries; a slot change at a cut eases in like a station.
- **Recut where mates disagree.** A straight can have different mates at each
  end without a station between them: the F from Bergen St runs with the G,
  then beside the A/C into Jay St. Measured whole it counted all three, ranked
  3rd of 4, while the G ranked 2nd of 2, so both landed on the same side. After
  the first membership pass, any mate pair whose bundle sets differ cuts each
  straight where the other's starts/ends, and membership runs again. Cutting
  at *every* curve end (or every mate end) made the map worse: each cut eases
  like a station and adds a slide. Pieces under CHECK m re-sample noisily (a
  75 m stub at Atlantic Av dropped the Q from the B's bundle), so mate cuts
  leave ≥ CHECK m either side. Overlap scan: 3.2 km → 2.4 km.
- **Forced flips land on the line that leaves.** With a fixed order, some
  junctions must cross (E/B/D at 7 Av–53 St). Side links are tried most
  carried-over mates first, so the skipped link — the flip — falls on the line
  leaving its mates (the E, which crosses 6 Av anyway), not between a pair that
  travels on together (the B/D swapped sides there before).
- **A slot change gets at least 80 m.** A one-vertex curve gave a zero-length
  slide: the 1 jumped a slot at a corner near South Ferry. Short curves borrow
  length from the straights either side.
- **Markers sit at the moved line ends,** not the raw platform: the centerline
  pull can move an end tens of meters.
- **Check overlaps by scan, not by eye.** Walk every piece, find parallel pieces
  of other services within 6 m, compare slots read against one fixed direction;
  < 0.75 apart is an overlap. What's left after the fixes is short slides.

## The Diagram view used the same bundler (removed 2026-12-04)
The Diagram view is gone; the Map is the only view. Its generator,
`scripts/generate-subway-diagram.mjs` (in git history), ran `sectionLines` on the schematic
(1 unit = 100 "m"), with three options: `smooth` (per-vertex slots, since SVG
offsets each vertex itself — no quarter-slot staircases), `axis` (left/right per
straight against a fixed SW axis: octilinear track never winds, and the group
vote put the 2/3 across the 1 at Chambers St), and `curveGap` (schematic corner
vertices are ~2 units apart, so the default split corners into fragments). The
schematic's few real gaps (N/Q at Union Sq, Canal St) are welded first; this
replaced the renderer weld and the per-segment `o`.

## `line-offset` follows line direction
It's in screen px (constant bundle width at any zoom), but offsets to the line's
right. Segments are stored a→b or b→a arbitrarily, so a slot must be read
against a shared axis, not the line's own direction (see "Read left/right once
per straight" above), or neighbors land on opposite sides.

## Also
- data.ny.gov intermittently serves a `healthdata.ny.gov` cert to Node's fetch
  (`ERR_TLS_CERT_ALTNAME_INVALID`); the generator retries.
- To debug geometry, plot the generated lines with `svc a-b o=` labels to an SVG
  and screenshot it with Playwright — far faster than reading the map without
  glyphs (the local `.env` has no MapTiler key).

## Logging a ride station to station (2026-12-03)

Click a station, then the one ridden to: `src/scripts/subway-ride.ts` offers every
line with track between them (Dijkstra in miles over that line's segments) and
"Log ride" marks the whole run plus both ends in one batched POST
(`{ kind, refs, on }`). Emulates anita.garden/noritetsu's pick-two-stops flow.
Subway rides are per service; regional rides are per **railroad**, because the
regional generator hands shared trunk track to one line only (the Ronkonkoma
line's own segments stop at Hicksville), so a per-line graph can't reach Jamaica.

## LIRR terminals and missing branches (2026-12-04)

- **The LIRR GTFS splits its service.** Branch routes stop at Jamaica, and
  "City Terminal Zone" carries Penn, Grand Central Madison, Atlantic Terminal and
  Woodside, while "Greenport Service" is its own route. Each needs a line of its
  own (CTZ, GPT), drawn on the infrastructure relations (Main Line, Penn Station
  Branch, Grand Central Branch, Atlantic Branch, LIC Branch), not the branches.
- **Concourse points sit far from the tracks.** The LIRR's Penn Station is 342 m
  from its rails, and Jamaica is 336 m. A 300 m snap cut every branch off short of
  both. They get a per-station allowance (`FAR`). Don't raise the global cutoff:
  Glen Rock's two NJT stations are about 350 m from each other's line.
- **Bypass tracks make hops that skip stations.** Kew Gardens - East New York
  went round Jamaica. A hop is dropped when the way through a third station is
  within 15% of it, longest hop first.
- **Overlapping markers:** a click picks the nearest station marker, subway or
  regional, so the LIRR Penn dot isn't swallowed by 34 St's.

## Ferries (2026-12-04)

NYC Ferry (mdb-515) and the Staten Island Ferry (mdb-518) live in
`regional-rail.js` beside the railroads (step 3b of the generator), so the map
layers, the sidebar rows and ride picking all work on them with no new code paths.
They have no rails, so a segment is the trip's GTFS shape cut at the points
nearest each landing. Notes:
- Only `route_type` 4: NYC Ferry's Rockaway shuttles (RES/RWS) are buses.
- The SI Ferry zip keeps its files in a folder: `unzip -j`.
- Skip-stop trips leave a hop beside the two it skips. Shapes are too rough to
  compare lengths, so any hop that two others join around is dropped.
- Check the courses against the coastline when no basemap key is around: plot the
  segments over `natural=coastline` from the BBBike PBF.
- Drawn dashed (`rr-ferry` layer). `line-dasharray` can't be data-driven, so it's a
  second layer on the same source, filtered by the `ferry` property.
