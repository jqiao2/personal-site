// Rate limit for the owner login (POST /api/auth/login).
//
// The site has one password and nothing else between a stranger and every
// write endpoint, so unlimited guesses would make its length the only defense.
// Every attempt is recorded in `login_attempts` (0089) and counted before a
// password is even compared, by claim_login_attempt (0091); a correct password
// clears that address's rows. So what stays is the failures:
//
//   - PER_IP_MAX from one address inside WINDOW_MINUTES locks that address out
//     until the oldest of them ages past the window.
//   - GLOBAL_MAX from everywhere in the same window locks out every browser that
//     has not signed in before, which is what stops a guesser who rotates
//     addresses. A browser that has carries a signed cookie (DEVICE_COOKIE in
//     auth.ts) and skips this cap, so a stranger can't use it to keep the owner out.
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

/**
 * The key an address is counted under. An IPv6 customer holds a whole /64, so
 * counting single addresses would give one guesser 2^64 fresh starts.
 */
export function addressKey(ip: string): string {
	if (!ip.includes(':') || ip.includes('.')) return ip;
	const [head, tail = ''] = ip.split('::');
	const before = head ? head.split(':') : [];
	const after = tail ? tail.split(':') : [];
	const zeros = Array(Math.max(0, 8 - before.length - after.length)).fill('0');

	return `${[...before, ...zeros, ...after].slice(0, 4).join(':')}::/64`;
}

/**
 * Take one of the tries left, or return false when there are none. Counted
 * before the password is compared and in one locked database step, so a burst of
 * parallel guesses can't all read the same count.
 */
export async function claimAttempt(ip: string, knownDevice: boolean): Promise<boolean> {
	const { data, error } = await supabaseAdmin.rpc('claim_login_attempt', {
		p_ip: addressKey(ip),
		p_window_minutes: WINDOW_MINUTES,
		p_ip_max: PER_IP_MAX,
		p_site_max: knownDevice ? null : GLOBAL_MAX,
	});

	if (error) {
		console.error('login rate limit unavailable, allowing attempt:', error.message);

		return true;
	}

	return data === true;
}

/** A correct password clears that address's failures. */
export async function clearFailures(ip: string): Promise<void> {
	await supabaseAdmin.from('login_attempts').delete().eq('ip', addressKey(ip));
}
