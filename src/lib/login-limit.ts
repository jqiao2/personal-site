// Rate limit for the owner login (POST /api/auth/login).
//
// The site has one password and nothing else between a stranger and every
// write endpoint, so unlimited guesses would make its length the only defense.
// Failed attempts are recorded in `login_attempts` (0089) and counted before a
// password is even compared:
//
//   - PER_IP_MAX failures from one address inside WINDOW_MINUTES locks that
//     address out until the oldest of them ages past the window.
//   - GLOBAL_MAX failures from everywhere in the same window locks everyone
//     out, which is what stops a guesser who rotates addresses. You stay
//     signed in on your own devices for 30 days, so a lockout costs a stranger
//     far more than it costs you.
//
// The store is Postgres rather than memory because each serverless instance
// has its own memory, and a guesser would simply be spread across them.
//
// FAILS OPEN. If the table can't be read (the migration not applied yet, a
// Supabase outage), the attempt is allowed and the error logged. Failing
// closed would lock the owner out of their own site over a database hiccup.
import { supabaseAdmin } from './supabase';

export const WINDOW_MINUTES = 15;

export const PER_IP_MAX = 10;

export const GLOBAL_MAX = 100;

/** How long rows are kept: long enough to be useful when looking back. */
const KEEP_HOURS = 24;

/**
 * The caller's address as Vercel's edge saw it. `x-real-ip` and the first hop
 * of `x-forwarded-for` are set by Vercel itself and can't be spoofed past it;
 * `clientAddress` is the fallback for the dev server.
 */
export function clientIp(request: Request, clientAddress?: string): string {
	const real = request.headers.get('x-real-ip')?.trim();

	if (real) return real;
	const forwarded = request.headers.get('x-forwarded-for')?.split(',')[0]?.trim();

	if (forwarded) return forwarded;

	return clientAddress || 'unknown';
}

/** True when this address (or the site as a whole) has used up its failures. */
export async function isLockedOut(ip: string): Promise<boolean> {
	const since = new Date(Date.now() - WINDOW_MINUTES * 60_000).toISOString();

	const [mine, everyone] = await Promise.all([
		supabaseAdmin
			.from('login_attempts')
			.select('id', { count: 'exact', head: true })
			.eq('ip', ip)
			.gte('at', since),
		supabaseAdmin.from('login_attempts').select('id', { count: 'exact', head: true }).gte('at', since),
	]);

	if (mine.error || everyone.error) {
		console.error('login rate limit unavailable, allowing attempt:', mine.error?.message ?? everyone.error?.message);

		return false;
	}

	return (mine.count ?? 0) >= PER_IP_MAX || (everyone.count ?? 0) >= GLOBAL_MAX;
}

/** Record one wrong password, and drop rows too old to matter. */
export async function recordFailure(ip: string): Promise<void> {
	const { error } = await supabaseAdmin.from('login_attempts').insert({ ip });

	if (error) console.error('could not record failed login:', error.message);

	const cutoff = new Date(Date.now() - KEEP_HOURS * 3_600_000).toISOString();

	await supabaseAdmin.from('login_attempts').delete().lt('at', cutoff);
}

/** A correct password clears that address's failures. */
export async function clearFailures(ip: string): Promise<void> {
	await supabaseAdmin.from('login_attempts').delete().eq('ip', ip);
}
