-- The black or white scanner border around each poster scan, found by
-- scripts/flight-poster-crops.mjs upload (scripts/poster-trim.mjs). Same
-- {x, y, w, h} fractions as `crop`, for the poster inside the border; null
-- when there is none. The crop editor frames within it and whitens outside it,
-- and the packer gets it as each crop's `clip`.
alter table public.flight_poster_crops add column if not exists trim jsonb;
