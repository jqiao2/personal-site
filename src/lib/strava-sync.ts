// Pull new rides from Strava — ACTIVITIES.md §4 step 3's engine.
//
// The archive importer carries the whole back-catalog once; this keeps it
// current. It polls `/athlete/activities` for anything started after the
// stored watermark, and for each new one it runs the SAME canonical pipeline
// every other provider does: parse (providers/strava.ts) → dedupe → exertion +
// route (toRows) → store. Nothing about a synced ride is stored differently
// from an imported one except its `activity_sources.provider` ('strava_api',
// which the API Agreement's attribution rule keys off — see ACTIVITIES.md §4).
//
// Triggered two ways, both in src/pages/api/activities/strava/sync.ts: the
// owner's "Sync now" button, and a daily Vercel cron.
import { supabaseAdmin } from './supabase';
import { getAccessToken, stravaGet } from './strava';
import { toRows, localDate, UnknownSportError, virtualizeGpslessRide } from './ingest/canonical';
import { activityToCanonical, type StravaActivity, type StravaStreams } from './ingest/providers/strava';
import {
	FIVE_MINUTES,
	thresholdsFrom,
	insertActivity,
	bumpGearDistance,
	defaultGearFor,
	type GearRow,
} from './activity-ingest';
import type { AthleteThresholds } from './activities';
import { linkRideMovies, movieColumns } from './ride-movies';
import { defaultLookup } from './ride-movies-lookup';

// A synced ride is Strava's copy, not the device's — same rung as the archive
// (strava_archive = 80). A device FIT dropped later (fidelity 90) still wins.
const STRAVA_API_FIDELITY = 80;

// The streams worth fetching: everything toRows/exertion can use.
const STREAM_KEYS = 'time,latlng,altitude,distance,heartrate,cadence,watts,velocity_smooth,temp,grade_smooth,moving';

export interface SyncResult {
	fetched: number;
	added: number;
	duplicate: number;
	failed: number;
	unknownSports: string[];
}

/** Why this Strava activity is already stored, or null. Same two rules as the
 *  file drop (add-activities.mjs): the exact external id, then same sport
 *  starting within five minutes (catches the archive/FIT copy of one ride). */
async function alreadyStored(a: StravaActivity, canonicalSport: string): Promise<string | null> {
	const { data: byId } = await supabaseAdmin
		.from('activity_sources')
		.select('activity_id')
		.eq('external_id', String(a.id))
		.limit(1)
		.maybeSingle();

	if (byId) return `external id ${a.id} is activity ${byId.activity_id}`;

	const t = Date.parse(a.start_date);

	const { data: near } = await supabaseAdmin
		.from('activities')
		.select('id, sport')
		.gte('started_at', new Date(t - FIVE_MINUTES).toISOString())
		.lte('started_at', new Date(t + FIVE_MINUTES).toISOString())
		.is('deleted_at', null);

	const match = (near ?? []).find((r) => r.sport === canonicalSport);

	return match ? `activity ${match.id} starts within 5 min` : null;
}

/** Strava gear id → our activity_gear id, by matching the Strava gear name to a
 *  gear name or nickname. Built once per run, and only if a ride carries gear.
 *
 *  The name comes from /gear/{id}, NOT /athlete. The detailed athlete only
 *  carries its bikes/shoes with the profile:read_all scope, which this app
 *  doesn't request (STRAVA_SCOPE is read,activity:read_all) — so athlete.bikes
 *  was always undefined and every ride landed untagged. /gear/{id} works on the
 *  activity scope. Resolutions are cached per id so a multi-ride sync hits each
 *  gear once.
 *
 *  ponytail: name match, not a stored id map. The archive never recorded
 *  Strava's gear ids, so name is what there is to match on; a rename on either
 *  side drops the tag (the ride lands untagged and stays editable). Good enough
 *  for a trickle of live rides; wire real ids in if it ever misses often. */
async function buildGearResolver(): Promise<(gearId: string | null | undefined) => Promise<number | null>> {
	const { data } = await supabaseAdmin.from('activity_gear').select('id, name, nickname').is('retired_at', null);
	const byName = new Map<string, number>();

	for (const g of (data ?? []) as { id: number; name: string; nickname: string | null }[]) {
		byName.set(g.name.toLowerCase(), g.id);

		if (g.nickname) byName.set(g.nickname.toLowerCase(), g.id);
	}

	const cache = new Map<string, number | null>();

	return async (gearId) => {
		if (!gearId) return null;
		const hit = cache.get(gearId);

		if (hit !== undefined) return hit;
		let id: number | null = null;

		try {
			const gear = (await stravaGet(`/gear/${gearId}`)) as { name?: string; nickname?: string };
			const name = gear.nickname || gear.name;
			id = name ? byName.get(name.toLowerCase()) ?? null : null;
		} catch {
			// A gear that 404s or a transient failure lands the ride untagged and
			// still editable — never fatal to the sync.
			id = null;
		}

		cache.set(gearId, id);

		return id;
	};
}

/** Every gear with the dates defaultGearFor needs, for the per-sport fallback
 *  when a ride names no Strava gear. Retired gear is included on purpose — an
 *  old ride synced late still belongs to whatever was in service that day. */
async function loadDefaultGear(): Promise<GearRow[]> {
	const { data } = await supabaseAdmin
		.from('activity_gear')
		.select('id, name, first_used_on, retired_at');

	return (data ?? []) as GearRow[];
}

/**
 * Poll Strava and store anything new. `max` caps how many activities one run
 * will pull (a page is 100), so the daily cron can't accidentally chew through
 * a rate limit if the watermark is far back.
 */
export async function syncStrava({ max = 100 }: { max?: number } = {}): Promise<SyncResult> {
	await getAccessToken(); // fail fast (and clearly) if not connected

	const { data: authRow } = await supabaseAdmin.from('strava_auth').select('last_sync_at').eq('id', 1).maybeSingle();
	const after = authRow?.last_sync_at ? Math.floor(Date.parse(authRow.last_sync_at) / 1000) : undefined;

	const { data: thresholdRows } = await supabaseAdmin
		.from('athlete_thresholds')
		.select('*')
		.order('effective_from', { ascending: true });

	const thresholds = (thresholdRows ?? []) as AthleteThresholds[];

	const result: SyncResult = { fetched: 0, added: 0, duplicate: 0, failed: 0, unknownSports: [] };
	let gearFor: ((id: string | null | undefined) => Promise<number | null>) | null = null;
	// Loaded once, the first time a ride needs a per-sport default (a run with no
	// shoes on Strava, say). Carries dates so a default only credits gear that
	// was in service on the ride's day.
	let defaultGear: GearRow[] | null = null;
	let newestStart = after ? after * 1000 : 0;
	let reachedMax = false;

	for (let page = 1; ; page++) {
		const params: Record<string, string | number> = { per_page: 100, page };

		if (after) params.after = after;
		const list = (await stravaGet('/athlete/activities', params)) as StravaActivity[];

		if (!Array.isArray(list) || !list.length) break;
		result.fetched += list.length;

		for (const summary of list) {
			if (result.added >= max) {
				reachedMax = true;
				break;
			}

			try {
				// The summary already carries sport_type; dedupe before spending two
				// GETs on a ride we already have.
				const sport = activityToCanonical(summary).sport;
				const dup = await alreadyStored(summary, sport);

				if (dup) {
					result.duplicate++;
					continue;
				}

				const detail = (await stravaGet(`/activities/${summary.id}`)) as StravaActivity;
				let streams: StravaStreams | null = null;

				try {
					streams = (await stravaGet(`/activities/${summary.id}/streams`, {
						keys: STREAM_KEYS,
						key_by_type: 'true',
					})) as StravaStreams;
				} catch {
					// No streams (manual entry, or Strava has none) — a normal reading.
					streams = null;
				}

				const canonical = virtualizeGpslessRide(activityToCanonical(detail, streams));
				const date = localDate(canonical.started_at, canonical.utc_offset_minutes ?? 0);
				const { activity, streams: streamRow, laps } = toRows(canonical, thresholdsFrom(thresholds, date));

				// Prefer the gear Strava names on the ride; if it names none (or the
				// name doesn't match), fall back to this sport's default — the same
				// table the file-upload path uses — so every synced activity lands on
				// the right gear, not just the bikes Strava tracks. Still editable
				// after, so a default is a first guess, not a fact.
				if (detail.gear_id) {
					if (!gearFor) gearFor = await buildGearResolver();
					const gearId = await gearFor(detail.gear_id);

					if (gearId) activity.gear_id = gearId;
				}

				if (activity.gear_id == null) {
					if (!defaultGear) defaultGear = await loadDefaultGear();
					const g = defaultGearFor(canonical.sport, date, defaultGear);

					if (g && !('out' in g)) activity.gear_id = g.id;
				}

				// "Ride movie: Harakiri (1962)" in the description links the film.
				// A failed lookup (TMDB down, say) stores the ride unlinked, never
				// drops it; the picker or the backfill script can link it later.
				try {
					const link = await linkRideMovies(activity.notes as string | null, defaultLookup);

					if (link) Object.assign(activity, movieColumns(link.movies), { notes: link.notes });
				} catch (err) {
					console.error(`strava sync: ride movie lookup for ${summary.id} failed —`, err);
				}

				await insertActivity(activity, streamRow, laps, {
					provider: 'strava_api',
					external_id: String(summary.id),
					external_url: `https://www.strava.com/activities/${summary.id}`,
					fidelity: STRAVA_API_FIDELITY,
					raw: { gear_id: detail.gear_id ?? null, sport_type: detail.sport_type ?? detail.type ?? null },
				});

				if (activity.gear_id) await bumpGearDistance(activity.gear_id as number, activity.distance_m as number);

				result.added++;
				newestStart = Math.max(newestStart, Date.parse(canonical.started_at));
			} catch (err) {
				if (err instanceof UnknownSportError) {
					result.failed++;

					if (!result.unknownSports.includes(err.providerType)) result.unknownSports.push(err.providerType);
				} else {
					result.failed++;
					console.error(`strava sync: activity ${summary.id} failed —`, err);
				}
			}
		}

		if (result.added >= max || list.length < 100) break;
	}

	// Advance the watermark to the newest ride we actually stored, so a failed
	// activity is retried next run rather than skipped. Only move it forward —
	// and NOT when the max cap cut the run short, or older un-pulled rides
	// (before the newest stored one) would be excluded by the `after` filter
	// forever. Leaving it put re-lists them next run; dedupe makes that cheap.
	if (result.added > 0 && newestStart > 0 && !reachedMax) {
		await supabaseAdmin
			.from('strava_auth')
			.update({ last_sync_at: new Date(newestStart).toISOString(), updated_at: new Date().toISOString() })
			.eq('id', 1);
	}

	return result;
}
