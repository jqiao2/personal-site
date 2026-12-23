# 0048 — How /subway's route strips are laid out

**Type:** strategy
**Applies when:** changing `src/scripts/subway-route-strip.ts`, the sidebar line diagrams on /subway, or the regional rail data they are drawn from.

## Symptom
The owner kept catching diagrams that read wrong. A branch was drawn above the
terminus it runs into (LIRR Hunterspoint and Long Island City above Penn). One
line split into two pieces (Montauk began at Babylon). A loop showed out of
running order (AirTrain JFK). Each fix covered one case. These rules were
never written down, so a later change could break them again.

## Rules (the owner's, Dec 2026)
- **Elbows, never diagonals.** A branch leaves its column on a rounded corner.
  Lanes are packed greedily, so the strip uses as few columns as it can.
- **Names beat transfer bullets.** When a row runs out of room, the bullets
  are cut and the station name keeps its full width.
- **Compass order.** A strip reads north to south, or west to east for a line
  that runs more that way (#340). A rooted tree that runs west to east (the
  LIRR's) follows it too: a plain branch whose far end lies west of its
  junction goes above the junction, far end first, and flows down into it. In
  the LIRR diagrams, Long Island City and Hunterspoint Avenue sit above
  Woodside, and Atlantic Terminal, Nostrand Avenue and East New York sit above
  Jamaica. North-south trees (NJ Transit, Metro-North) still hang every branch
  below its junction. Turned over, NJ Transit's branches north of Secaucus
  read as broken loops, and the owner hasn't asked for that change.
- **Commuter rail hangs from its city terminals.** The tree starts at Penn,
  with Grand Central beside it and Hoboken for NJ Transit. This applies to a
  whole railroad's diagram and to every LIRR line. Atlantic Terminal is not a
  root; it is a branch, placed by the compass rule.
- **Trunk first.** The tree follows the track the most lines share (a
  max-weight tree). At each junction the longest branch continues in the
  junction's own column.
- **A run that ends on a loop continues around it** in running order. Only the
  closing track takes a side column (AirTrain JFK's terminal area).
- **Leave out express skip-stops.** Hovering a row never pans the map.

## Data the rules depend on
- **A line is what its timetable says it is**, not its GTFS route. Examples:
  - The LIRR's 10 branches come from mta.info. Greenport is part of
    Ronkonkoma.
  - The City Terminal Zone is shared trunk only.
  - Every branch through Jamaica runs to Penn, Grand Central and Atlantic.
  - A LIRR branch's gaps are always filled, even ones longer than 15 mi.
- **Drop track that no passenger train runs on**, even when a line's OSM
  relation includes it. This is `NO_SERVICE` in the generator:
  - LIC to Penn, through Sunnyside Yard.
  - Jamaica to Hunterspoint, on the freight-only lower Montauk.
- **One station is one row.** `SAME_STATION` folds these together:
  - Penn, Grand Central and Secaucus's two levels.
  - The AirTrain platforms at Jamaica and Newark Airport.
- **One-way service has a direction.** `d` on `RR_SEGS` marks AirTrain JFK's
  loop, and rides follow it.

## Seen
- 2026-12-07 to 2026-12-23 — PRs #337, #340, #342 to #346, and the LIC and Atlantic ordering fix.
