# Data with an owner-only part is read with the service role, then redacted

**Type:** strategy
**Applies when:** adding a read of activities, visits, friends or the screening
queue, exposing one through an API route, or rebuilding one of their views.

## The rule

The anon key can't read these at all (migration 0092): the activity tables and
views, gear, `friends`, `log_friends`, `screening_queue`, `restaurant_diary`,
`logs_with_movie`. The server reads them with `supabaseAdmin`, so nothing behind
the query protects them. The `src/lib` function that reads them has to.

- It takes `isOwner = false`, so a caller that forgets gets the visitor's copy.
- Activities go through `redactActivities`, `hideEndpoints` or `visitorStreams`
  (`activity-privacy.ts`); visits through `visitsFor`; the queue through `toEntry`.
- An API route is a visitor-facing read too. A page that hides a field in its
  markup says nothing about the JSON route beside it.

## Hiding where a route starts

Every copy of the track has to be cut the same way: `polyline`, the `latlng`
stream behind the chart cursor, the `route_path` thumbnail, the heatmap, and the
start, end and bounding-box columns. The cut is a fixed grid cell, not a circle
around the start. Many routes cut at one circle draw it, and its center is the
address.

## Traps

- Supabase grants anon SELECT on every new table and view in `public`, so
  rebuilding one of these views gives the grant back. Repeat the revoke.
- The deployed site shares the database. Deploy the code that uses the service
  role first, then apply the revoke. A new function goes the other way round.
- The archive is built from today's `src/lib` but can't be checked by an agent: a
  page there that queries one of these tables with the anon key breaks at the
  revoke, and one that calls a changed function gets the visitor's copy.
