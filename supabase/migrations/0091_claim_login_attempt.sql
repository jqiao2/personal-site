-- The login rate limit (src/lib/login-limit.ts) counted recent failures and then
-- inserted one, as separate requests, so parallel guesses could all read the same
-- count. This does both under one lock and answers "may this attempt go ahead?".
--
-- p_site_max is null for a browser that has signed in before: it skips the
-- site-wide cap, so a stranger using that cap up can't lock the owner out.
--
-- Safe to apply before the code that calls it. Without it the login works but is
-- not rate limited, so apply it first.
create or replace function public.claim_login_attempt(
	p_ip text,
	p_window_minutes integer,
	p_ip_max integer,
	p_site_max integer default null
) returns boolean
language plpgsql
security invoker
set search_path = ''
as $$
declare
	mine integer;
	everyone integer;
begin
	perform pg_advisory_xact_lock(hashtextextended('login_attempts', 0));

	delete from public.login_attempts where at < now() - interval '24 hours';

	select count(*) filter (where ip = p_ip), count(*)
	into mine, everyone
	from public.login_attempts
	where at >= now() - make_interval(mins => p_window_minutes);

	if mine >= p_ip_max or (p_site_max is not null and everyone >= p_site_max) then
		return false;
	end if;

	insert into public.login_attempts (ip) values (p_ip);

	return true;
end;
$$;

revoke execute on function public.claim_login_attempt(text, integer, integer, integer) from public, anon, authenticated;
grant execute on function public.claim_login_attempt(text, integer, integer, integer) to service_role;
