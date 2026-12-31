-- The anon key can no longer read private activities, people's names or the
-- screening queue.
--
-- These tables have a "public read" policy that is `using (true)`, and the rule
-- for what a visitor may see lives in the server (src/lib/activity-privacy.ts,
-- visitsFor in src/lib/restaurants.ts, toEntry in src/lib/screening-queue.ts).
-- That is only a rule if nothing can go around it, so the server reads these with
-- the service role and the anon key gets nothing.
--
-- APPLY ONLY AFTER the code that reads them with supabaseAdmin is deployed. The
-- deployed site shares this database, and older code reads them with the anon key.
--
-- Supabase grants anon SELECT on every new table and view in `public`. Rebuilding
-- one of these views gives the grant back, so repeat its revoke there.
revoke all on
	public.activities,
	public.activity_streams,
	public.activity_laps,
	public.activity_sources,
	public.activity_gear,
	public.gear_components,
	public.athlete_thresholds,
	public.activity_list,
	public.activity_days,
	public.activity_months
from anon, authenticated;

-- 0089 granted this table column by column, so one column can go on its own.
revoke select (friends) on public.restaurant_visits from anon, authenticated;

revoke all on
	public.friends,
	public.log_friends,
	public.screening_queue,
	-- Both views select who was there, so the anon key could not run them anyway.
	public.restaurant_diary,
	public.logs_with_movie
from anon, authenticated;
