// The one runnable check on the activity log's privacy rule. If this file
// passes and the pages still leak, the leak is a page that skipped the data
// layer — which is the only failure mode left by design.
//
//   node --import ./scripts/ts-hook.mjs scripts/privacy.test.mjs
//
// Same shape as scripts/gear.test.mjs — plain asserts, no framework. It imports
// src/lib/activity-privacy.ts, which is deliberately free of any database
// import so this can run with no .env and no network.
import assert from 'node:assert/strict';
import {
	redactActivities,
	visitorQuery,
	defaultPrivate,
	onPublicHeatmap,
	visiblePolyline,
	visitorStreams,
} from '../src/lib/activity-privacy.ts';
import { bounds, decodePolyline, encodePolyline, haversine, routePath } from '../src/lib/route-shape.ts';

const ride = (over = {}) => ({
	id: 7,
	sport: 'ride',
	sub_sport: 'gravel',
	parent_id: null,
	leg: null,
	title: 'Morning loop from the house',
	notes: 'legs felt good',
	started_at: '2026-03-04T14:02:11Z',
	local_date: '2026-03-04',
	elapsed_seconds: 7200,
	moving_seconds: 6800,
	distance_m: 52000,
	elevation_gain_m: 700,
	avg_hr: 142,
	avg_power_w: 210,
	exertion: 88,
	exertion_method: 'tss',
	exertion_confidence: 'measured',
	polyline: '_p~iF~ps|U_ulLnnqC',
	route_path: 'M 10 10 L 90 90',
	start_lat: 47.61,
	start_lng: -122.33,
	start_place: 'Ballard, Seattle',
	gear_id: 3,
	gear_name: 'Cervélo S3',
	gear_nickname: 'the road bike',
	favorite_rank: 1,
	has_streams: true,
	device_name: 'Wahoo ELEMNT',
	private: true,
	...over,
});

// --- The owner sees the row untouched --------------------------------------
{
	const [row] = redactActivities([ride()], true);
	assert.equal(row.title, 'Morning loop from the house');
	assert.equal(row.route_path, 'M 10 10 L 90 90');
	assert.equal(row.redacted, undefined, 'the owner never gets a redacted row');
}

// --- A visitor sees the sport and the day, and nothing else -----------------
{
	const [row] = redactActivities([ride()], false);
	assert.equal(row.redacted, true);
	assert.equal(row.sport, 'ride', 'the sport is the whole point of the card');
	assert.equal(row.local_date, '2026-03-04', 'the day is what puts it in the grid');
	assert.equal(row.title, '');
	assert.equal(row.elapsed_seconds, 0);

	// Everything else must be null. Asserted by walking the row rather than by
	// naming fields, so a column added to activity_list tomorrow is covered by
	// this test on the day it appears instead of the day someone remembers.
	const allowed = new Set(['id', 'sport', 'local_date', 'elapsed_seconds', 'title', 'has_streams', 'private', 'redacted']);

	for (const [key, value] of Object.entries(row)) {
		if (allowed.has(key)) continue;
		assert.equal(value, null, `${key} survived redaction`);
	}

	// The ones that would actually identify a person, called out by name so a
	// failure reads as what it is rather than as "some key survived".
	assert.equal(row.start_lat, null, 'a start point is a home address');
	assert.equal(row.route_path, null);
	assert.equal(row.polyline, null);
	assert.equal(row.start_place, null);
	assert.equal(row.started_at, null, 'the time of day says when the house is empty');
	assert.equal(row.notes, null);
	assert.equal(row.gear_nickname, null);
}

// --- Published activities pass through untouched ---------------------------
{
	const [row] = redactActivities([ride({ private: false })], false);
	assert.equal(row.redacted, undefined);
	assert.equal(row.title, 'Morning loop from the house', 'private=false is the opt-out');
}

// --- Fail closed: anything but an explicit false is private ----------------
for (const value of [undefined, null, true, 'false', 0]) {
	const [row] = redactActivities([ride({ private: value })], false);
	assert.equal(row.redacted, true, `private=${String(value)} must redact — only a real false publishes`);
}

// --- A mixed page redacts per row, not per page ----------------------------
{
	const rows = redactActivities([ride({ id: 1 }), ride({ id: 2, private: false }), ride({ id: 3 })], false);
	assert.deepEqual(rows.map((r) => Boolean(r.redacted)), [true, false, true]);
}

// --- visitorQuery: the filters are an oracle, so only two survive -----------
{
	const asked = {
		sports: ['ride'],
		dateFrom: '2026-01-01',
		dateTo: '2026-03-31',
		sortDir: 'asc',
		// Every one of these reads a private number by binary search.
		distanceMinM: 100000,
		distanceMaxM: 200000,
		durationMinS: 3600,
		durationMaxS: 7200,
		elevationMinM: 500,
		elevationMaxM: 1500,
		exertionMin: 50,
		exertionMax: 150,
		hasGps: true,
		gearIds: [3],
		indoor: false,
		hasPower: true,
		hasHr: true,
		place: 'Ballard',
		favoritesOnly: true,
		personalBestOnly: true,
		measuredOnly: true,
		sort: 'exertion',
		includeChildren: true,
	};

	const q = visitorQuery(asked);
	assert.deepEqual(q.sports, ['ride'], 'sport is on the card already');
	assert.equal(q.dateFrom, '2026-01-01', 'so is the day');
	assert.equal(q.dateTo, '2026-03-31');
	assert.equal(q.sort, 'date', 'a stat sort leaks the ordering with no filter set at all');

	for (const key of Object.keys(asked)) {
		if (['sports', 'dateFrom', 'dateTo', 'sortDir', 'sort'].includes(key)) continue;
		assert.equal(q[key], undefined, `${key} reached the query`);
	}
}

// --- onPublicHeatmap: public, top-level, and before August 2022 --------------
{
	const track = (over = {}) => onPublicHeatmap({ private: false, parent_id: null, local_date: '2022-07-31', ...over });
	assert.equal(track(), true);
	assert.equal(track({ local_date: '2022-08-01' }), false, 'the cutoff day itself is out');
	assert.equal(track({ local_date: '2026-01-01' }), false);
	assert.equal(track({ parent_id: 4 }), false);

	for (const value of [undefined, null, true]) assert.equal(track({ private: value }), false);
}

// ---------------------------------------------------------------------------
// defaultPrivate — the rule an import applies, mirroring migration 0061.
// ---------------------------------------------------------------------------
{
	// Seattle, UTC-7. 2026-03-04 is a Wednesday, 2026-03-07 a Saturday.
	const pdt = -7 * 60;
	const at = (utc, secs = 3600) => defaultPrivate(utc, pdt, secs);

	assert.equal(at('2026-03-04T13:00:00Z'), false, 'Wed 06:00 local, before work');
	assert.equal(at('2026-03-05T02:00:00Z'), false, 'Wed 19:00 local, after work');
	assert.equal(at('2026-03-04T18:00:00Z'), true, 'Wed 11:00 local, mid-work');
	assert.equal(at('2026-03-04T15:30:00Z', 2 * 3600), true, 'starts 08:30, ends 10:30 — overlaps');
	assert.equal(at('2026-03-04T23:30:00Z', 2 * 3600), true, 'starts 16:30, ends 18:30 — overlaps');
	assert.equal(at('2026-03-07T18:00:00Z'), false, 'Saturday 11:00 is not work');
	assert.equal(at('2026-03-04T13:00:00Z', 17 * 3600), true, 'long enough to swallow a work window');
	assert.equal(defaultPrivate('2026-03-07T18:00:00Z', null, 3600), true, 'unknown local time stays private');
	assert.equal(defaultPrivate('not a date', pdt, 3600), true, 'unparseable stays private');
	// The endpoints themselves: 09:00 is work, 17:00 is not.
	assert.equal(at('2026-03-04T16:00:00Z', 0), true, 'Wed 09:00 exactly');
	assert.equal(at('2026-03-05T00:00:00Z', 0), false, 'Wed 17:00 exactly');
}

// ---------------------------------------------------------------------------
// A published route is shown without its two ends.
// ---------------------------------------------------------------------------
{
	// 20 km due northeast and back, from a made-up door. The second door is a few
	// meters from a cell's edge, where a plain cell would show the next step.
	for (const door of [[40.0051, -100.0049], [40.00999, -100.00001]]) {
		const out = Array.from({ length: 1000 }, (_, i) => [door[0] + i * 0.00013, door[1] + i * 0.00017]);
		const track = [...out, ...out.toReversed()];
		const box = bounds(track);

		const published = ride({
			private: false,
			polyline: encodePolyline(track),
			route_path: routePath(track),
			start_lat: door[0],
			start_lng: door[1],
			end_lat: door[0],
			end_lng: door[1],
			bbox_w: box.w,
			bbox_s: box.s,
			bbox_e: box.e,
			bbox_n: box.n,
		});

		const [seen] = redactActivities([published], false);
		const [owned] = redactActivities([published], true);

		assert.equal(owned, published, 'the owner keeps the whole route');
		assert.equal(seen.title, published.title, 'a published ride keeps its title');

		for (const key of Object.keys(seen).filter((k) => /^(start|end)_l|^bbox_/.test(k))) {
			assert.equal(seen[key], null, `${key} reached a visitor`);
		}

		const near = (points) => Math.min(...points.map((p) => haversine(p, door)));
		const shown = decodePolyline(seen.polyline);
		assert.ok(near(shown) > 330, `the route comes within ${Math.round(near(shown))} m of the door`);
		assert.ok(shown.length > track.length * 0.8, 'the rest of the route is kept');

		// The thumbnail must not add the ends back. Its hidden share is cut and the
		// rest is fitted to the box again, so the drawing still fills it.
		const nums = seen.route_path.match(/-?[\d.]+/g).map(Number);
		assert.notEqual(seen.route_path, published.route_path);
		assert.ok(Math.min(...nums) >= 5.9 && Math.max(...nums) <= 94.1, 'the thumbnail fits its box');

		const streams = visitorStreams({ latlng: track, time_s: track.map((_, i) => i) });
		assert.equal(streams.latlng.length, track.length, 'samples stay aligned');
		assert.ok(near(streams.latlng) > 330, 'the chart cursor stops short of the door');
	}

	// Never leaves the hidden cells: there is no route to show.
	assert.equal(visiblePolyline(encodePolyline([[40.005, -100.005], [40.006, -100.006]])), null);
	assert.equal(visitorStreams({ latlng: [[40.005, -100.005]] }).latlng, null);

	// Nothing to place the thumbnail with, so nothing is drawn.
	assert.equal(redactActivities([ride({ private: false })], false)[0].route_path, null);
}

console.log('privacy.test.mjs: ok');
