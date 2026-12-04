-- How each flight poster is framed on the 3:4 panel, picked by hand at
-- /projects/flight-poster/crop.
--
-- One row per poster in poster-crawler's manifest (jqiao2/flight-poster), keyed
-- by the manifest id ("panam:alaska-1", "drawn:ABE"). Rows and their preview
-- images (R2, under flight-poster/) come from scripts/flight-poster-crops.mjs
-- upload, run on the PC that holds the posters. `crop` is null until the owner
-- saves one; the packer (tools/pack_library.py) reads them back through the
-- same script's export command and falls back to a centered fill.
--
-- crop = {x, y, w, h}: the frame as fractions of the source image. A side may
-- run past 0..1 when the poster is zoomed out to fit; the packer pads white.
create table if not exists public.flight_poster_crops (
	id         text primary key,
	source     text not null,
	title      text not null default '',
	city       text not null default '',
	iata       text,
	image_path text not null,
	width      integer not null check (width > 0),
	height     integer not null check (height > 0),
	crop       jsonb,
	cropped_at timestamptz,
	created_at timestamptz not null default now()
);

-- RLS on with no policy: service role only, after requireOwner().
alter table public.flight_poster_crops enable row level security;
