-- Security hardening from the 2026-12-11 audit.
--
-- 1. PRIVATE COLUMNS ARE NO LONGER READABLE WITH THE ANON KEY.
--
-- logs, restaurant_visits and activities each have a "public read" policy that
-- is `using (true)`, and the anon role had SELECT on the whole table. So
-- although every visitor-facing read is careful never to name private_note /
-- private_notes (see 0054, 0055), anyone holding the anon key could ask for
-- them directly over PostgREST. The anon key only lives on the server today,
-- but it is not a secret by Supabase's design, and a leak should not expose the
-- notes. The owner reads them with the service role (supabaseAdmin), which is
-- unaffected.
--
-- Postgres can't revoke one column out of a table-wide grant, so the grant is
-- replaced by a column list. THE CATCH: a column added to one of these three
-- tables later is invisible to anon (and to every security_invoker view built
-- on it, such as activity_list and restaurant_diary) until a migration grants
-- it. Add `grant select (new_column) on public.<table> to anon, authenticated;`
-- beside the `alter table … add column` unless the column is private.
revoke select on public.logs from anon, authenticated;
grant select (
	id, movie_id, watched_date, rating, review_text, rewatched, liked, created_at,
	log, updated_at, deleted_at, medium, theater_id, format_id
) on public.logs to anon, authenticated;

revoke select on public.restaurant_visits from anon, authenticated;
grant select (
	id, restaurant_id, visited_on, rating, verdict, hearted, revisit, friends,
	review, tags, created_at, updated_at, deleted_at, eaten_at
) on public.restaurant_visits to anon, authenticated;

revoke select on public.activities from anon, authenticated;
grant select (
	id, sport, sub_sport, parent_id, leg, title, notes, started_at, local_date,
	utc_offset_minutes, timezone, elapsed_seconds, moving_seconds, distance_m,
	elevation_gain_m, elevation_loss_m, elev_high_m, elev_low_m, avg_speed_ms,
	max_speed_ms, avg_hr, max_hr, avg_cadence, avg_power_w, max_power_w,
	normalized_power_w, work_kj, calories, avg_temp_c, pool_length_m,
	total_strokes, avg_swolf, exertion, exertion_method, exertion_confidence,
	intensity_factor, polyline, route_path, start_lat, start_lng, end_lat,
	end_lng, bbox_w, bbox_s, bbox_e, bbox_n, start_place, gear_id, has_streams,
	device_name, created_at, updated_at, deleted_at, tags, private,
	hide_from_review, ski_segments, movie_tmdb_id, movie_title, extra_movies
) on public.activities to anon, authenticated;

-- 2. logs_with_movie runs as the caller, like every other view here.
--
-- It was the one view left as SECURITY DEFINER (Supabase's advisor flags it as
-- an error): it read the base tables with the view owner's rights, so it would
-- have bypassed RLS and the column grants above. Every column it selects is
-- granted to anon, and every table it joins has a public read policy, so
-- visitors see exactly what they saw before.
alter view public.logs_with_movie set (security_invoker = true);

-- 3. Failed logins, for the rate limit in src/pages/api/auth/login.ts.
--
-- One row per wrong password. The login route counts recent rows per client IP
-- (and overall) before checking a password, and deletes rows older than a day
-- as it goes, so the table stays a few rows long. Only the service role
-- touches it: RLS on with no policies.
create table if not exists public.login_attempts (
	id bigint generated always as identity primary key,
	ip text not null,
	at timestamptz not null default now()
);

alter table public.login_attempts enable row level security;

revoke all on public.login_attempts from anon, authenticated;

comment on table public.login_attempts is
	'Failed owner logins (ip, time) for the login rate limit. Pruned to a day by the login route.';

-- 4. rls_auto_enable is an event-trigger function Supabase installed; nobody
-- should call it over the API. Event triggers don't check EXECUTE, so this
-- changes nothing about it firing.
revoke execute on function public.rls_auto_enable() from anon, authenticated, public;
