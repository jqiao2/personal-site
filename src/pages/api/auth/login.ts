import type { APIRoute } from 'astro';
import {
	checkPassword,
	createSessionToken,
	COOKIE_NAME,
	OWNER_HINT_COOKIE,
	sessionCookieOptions,
	ownerHintCookieOptions,
} from '../../../lib/auth';
import { json, apiError } from '../../../lib/http';
import { clearFailures, clientIp, isLockedOut, recordFailure, WINDOW_MINUTES } from '../../../lib/login-limit';

export const prerender = false;

// POST /api/auth/login  { password }
// On success, sets the signed httpOnly session cookie. Phone-friendly: log in
// once and the cookie sticks for 30 days. Wrong passwords are rate limited per
// address and overall (src/lib/login-limit.ts); a locked-out caller gets 429
// without the password being compared at all.
export const POST: APIRoute = async (ctx) => {
	const { request, cookies } = ctx;
	let body: { password?: string };

	try {
		body = await request.json();
	} catch {
		return apiError('expected JSON body', 400);
	}

	const ip = clientIp(request, safeClientAddress(() => ctx.clientAddress));

	if (await isLockedOut(ip)) {
		return json({ error: 'too many attempts' }, 429, { 'retry-after': String(WINDOW_MINUTES * 60) });
	}

	if (!checkPassword(body.password ?? '')) {
		await recordFailure(ip);

		return apiError('invalid password', 401);
	}

	await clearFailures(ip);

	cookies.set(COOKIE_NAME, await createSessionToken(), sessionCookieOptions());
	// The readable companion, set in lockstep so the header can hide the "Log in"
	// button client-side on statically-served pages. Carries no authority.
	cookies.set(OWNER_HINT_COOKIE, '1', ownerHintCookieOptions());

	return json({ ok: true });
};

/** Astro throws when reading `clientAddress` on an adapter that can't supply it. */
function safeClientAddress(read: () => string): string | undefined {
	try {
		return read();
	} catch {
		return undefined;
	}
}
