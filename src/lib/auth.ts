// Owner auth for the single-user diary. There's exactly one user (you), so
// instead of a full auth system we use one password and a signed session cookie.
//
// Flow: POST /api/auth/login with the password → we set an httpOnly, signed
// cookie → write endpoints call requireOwner() to check it. The cookie value is
// `<expiry>.<hmac>`, signed with SESSION_SECRET and the password so it can't be
// forged. To sign every device out, change either one in Vercel and redeploy.
import { createHash, timingSafeEqual } from 'node:crypto';
import type { AstroCookies } from 'astro';

export const COOKIE_NAME = 'film_session';

// A NON-httpOnly companion to the session cookie, carrying no authority at all.
// The signed `film_session` above is the only thing the server ever trusts;
// this one exists solely so client JS can read one bit — "is the owner signed
// in on this device" — WITHOUT a server round trip. That is what lets a page be
// served as one static file to everybody: the header renders the visitor's
// "Log in" button unconditionally, and a tiny inline script hides it before
// paint when this cookie is present. See SiteHeader.astro.
//
// It is set and cleared in lockstep with the session (login/logout). Forging it
// buys nothing: it changes only whether a button is hidden, never what the
// server will do — every real gate still calls requireOwner() against the
// signed cookie. Not httpOnly by design (JS must read it); everything else
// matches the session cookie so the two travel and expire together.
export const OWNER_HINT_COOKIE = 'owner';

// The owner's write stamp. The owner's pages are browser-cached for a short
// while, varied on Cookie (see src/middleware.ts), and the middleware re-stamps
// this cookie after every successful owner write under /api/. A new value
// changes the Cookie header, so every copy the browser holds misses at once.
// That is what lets a save that redirects with `location.href = …` land on a
// fresh page instead of the cached one. Carries no authority; the value is
// just a timestamp.
export const WRITE_STAMP_COOKIE = 'wv';

// Marks a browser that has signed in before, for a year. It signs nobody in: it
// only lets that browser past the site-wide cap on failed logins, so a stranger
// using the cap up can't lock the owner out (login-limit.ts).
export const DEVICE_COOKIE = 'known_device';

const DEVICE_AGE_SECONDS = 60 * 60 * 24 * 365;

export const MAX_AGE_SECONDS = 60 * 60 * 24 * 30; // 30 days

const encoder = new TextEncoder();

function secret(): string {
	const s = import.meta.env.SESSION_SECRET;

	if (!s) throw new Error('SESSION_SECRET is not set');

	return s;
}

function base64url(bytes: ArrayBuffer): string {
	const b64 = btoa(String.fromCharCode(...new Uint8Array(bytes)));

	return b64.replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

async function hmac(data: string): Promise<string> {
	const key = await crypto.subtle.importKey(
		'raw',
		// The password is part of the key, so changing it ends every session.
		encoder.encode(`${secret()}\n${import.meta.env.ADMIN_PASSWORD ?? ''}`),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign'],
	);

	const sig = await crypto.subtle.sign('HMAC', key, encoder.encode(data));

	return base64url(sig);
}

/**
 * Constant-time string comparison that also hides the expected length.
 *
 * Both sides are hashed first, so the comparison always runs over 32 bytes
 * whatever was submitted. Comparing the raw strings would return early on a
 * length mismatch, and the time that takes tells a guesser how long the
 * password or token is.
 */
function safeEqual(a: string, b: string): boolean {
	const ha = createHash('sha256').update(a).digest();
	const hb = createHash('sha256').update(b).digest();

	return timingSafeEqual(ha, hb);
}

/** Check a submitted password against ADMIN_PASSWORD. */
export function checkPassword(input: string): boolean {
	const expected = import.meta.env.ADMIN_PASSWORD;

	if (!expected) throw new Error('ADMIN_PASSWORD is not set');

	return typeof input === 'string' && input.length > 0 && safeEqual(input, expected);
}

/**
 * 'unconfigured' is deliberately not merged into 'unauthorized'. The caller is
 * a Kindle with no screen to show an error on, so the difference between "your
 * token is wrong" and "the server has no token to compare against" is the
 * difference between a two-minute fix and an evening of guessing.
 */
export type SyncAuthResult = 'ok' | 'unauthorized' | 'unconfigured';

/**
 * Check an `Authorization: Bearer …` header against READING_SYNC_TOKEN.
 *
 * The reading sync is machine-to-machine — a Kindle running KOReader, with no
 * cookie jar and no login page — so it carries a static bearer token instead of
 * the owner session above. Same constant-time comparison, which hashes both
 * sides first, so a token of the wrong size neither throws nor leaks its length.
 *
 * Returns rather than throws on a missing environment variable: a config
 * mistake should surface as a described failure, not a stack trace the runtime
 * turns into an opaque 500.
 */
export function checkSyncToken(
	header: string | null | undefined,
	expected: string | undefined = import.meta.env.READING_SYNC_TOKEN,
): SyncAuthResult {
	if (!expected) return 'unconfigured';

	if (typeof header !== 'string') return 'unauthorized';
	const match = /^Bearer\s+(.+)$/i.exec(header.trim());

	if (!match) return 'unauthorized';

	return safeEqual(match[1], expected) ? 'ok' : 'unauthorized';
}

/** Mint a signed session token that expires MAX_AGE_SECONDS from now. */
export function createSessionToken(): Promise<string> {
	return createToken('session', MAX_AGE_SECONDS);
}

export function createDeviceToken(): Promise<string> {
	return createToken('device', DEVICE_AGE_SECONDS);
}

/** What a token is for is signed with it, so one kind can't pass for the other. */
type TokenUse = 'session' | 'device';

async function createToken(use: TokenUse, seconds: number): Promise<string> {
	const exp = Date.now() + seconds * 1000;
	const sig = await hmac(`${use}:${exp}`);

	return `${exp}.${sig}`;
}

async function isValidToken(use: TokenUse, token: string | undefined): Promise<boolean> {
	if (!token) return false;
	const dot = token.lastIndexOf('.');

	if (dot < 0) return false;
	const expPart = token.slice(0, dot);
	const sig = token.slice(dot + 1);
	const exp = Number.parseInt(expPart, 10);

	if (!Number.isFinite(exp) || exp < Date.now()) return false;
	const expected = await hmac(`${use}:${expPart}`);

	return safeEqual(sig, expected);
}

/**
 * Owner without a login, when and only when this is a local dev server.
 *
 * Almost the entire site is owner-gated — the log composer, the watchlist
 * toggles, the whole right-hand half of a book page — so a dev server that
 * treats you as a visitor can only ever exercise the small public part of what
 * is being built. Logging in to check a button is friction on every restart, in
 * every worktree.
 *
 * This cannot reach production, and not by convention: `import.meta.env.DEV` is
 * substituted by Vite at transform time, so in any built bundle this function
 * begins `if (!false) return false` and the rest is dead code the minifier
 * removes. There is no environment variable Vercel could be given that turns it
 * back on, because the branch is not in the deployed file at all.
 *
 * Set `OWNER_DEV=0` in .env to opt out and browse the dev server as a stranger
 * — which is the only way to check what a visitor is not supposed to see.
 */
function isDevOwner(): boolean {
	if (!import.meta.env.DEV) return false;
	const flag = import.meta.env.OWNER_DEV;

	return flag !== '0' && flag !== 'false';
}

/** True if the request carries a valid owner session cookie. */
export function requireOwner(cookies: AstroCookies): Promise<boolean> {
	if (isDevOwner()) return Promise.resolve(true);

	return isValidToken('session', cookies.get(COOKIE_NAME)?.value);
}

/** True when this browser has signed in within the last year. */
export function isKnownDevice(cookies: AstroCookies): Promise<boolean> {
	return isValidToken('device', cookies.get(DEVICE_COOKIE)?.value);
}

/** True for Vercel's cron, which sends `Bearer $CRON_SECRET` when that is set. */
export function isCron(request: Request): boolean {
	const secret = import.meta.env.CRON_SECRET;

	if (!secret) return false;

	return safeEqual(request.headers.get('authorization') ?? '', `Bearer ${secret}`);
}

/** Options for the session cookie. Secure in production, httpOnly always. */
export function sessionCookieOptions(): {
	httpOnly: boolean;
	secure: boolean;
	sameSite: 'lax';
	path: string;
	maxAge: number;
} {
	return {
		httpOnly: true,
		secure: import.meta.env.PROD,
		sameSite: 'lax',
		path: '/',
		maxAge: MAX_AGE_SECONDS,
	};
}

export function deviceCookieOptions(): ReturnType<typeof sessionCookieOptions> {
	return { ...sessionCookieOptions(), maxAge: DEVICE_AGE_SECONDS };
}

/** Options for the owner-hint cookie: identical to the session cookie's except
 *  httpOnly is off, because the whole point is that client JS can read it (see
 *  OWNER_HINT_COOKIE). It carries no authority, so exposing it to JS is safe. */
export function ownerHintCookieOptions(): ReturnType<typeof sessionCookieOptions> {
	return { ...sessionCookieOptions(), httpOnly: false };
}
