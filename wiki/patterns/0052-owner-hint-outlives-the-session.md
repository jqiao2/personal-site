# 0052 — The owner hint can outlive the session

**Type:** failure-mode
**Applies when:** owner buttons show but do nothing, "Log in" is missing for a signed-out owner, or a change ends existing sessions (secret, password, token format).

## Symptom
On /films, "+ Log film" and "+ To watch" are visible and clicking them does nothing. No console error. It works in dev.

## Root cause
The header shows owner buttons from the readable `owner=1` cookie ([0019](0019-owner-hint-cookie-frees-static-pages.md)), but the editors are rendered only when `requireOwner()` accepts the signed `film_session`. The two cookies expire together, but a session can end early: #369 changed what the token signs, so every existing session became invalid while its hint stayed. The same hint hides "Log in", so there was no visible way back in.

## Fix
`src/middleware.ts` clears the session, hint and write-stamp cookies when a page request has the hint without a valid session. `Set-Cookie` lands before the header's inline script runs, so that same response already shows "Log in". Prerendered pages don't run the middleware; they recover after the next on-demand page.

## Reproduce
Dev is always the owner, so set `OWNER_DEV=0` in `.env` and give Playwright the cookies `owner=1` and a junk `film_session`.

## Seen
- 2026-12-31 — /films header buttons after #369.
