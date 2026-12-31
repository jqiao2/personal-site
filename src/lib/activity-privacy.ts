// The privacy rule for the activity log, in one file with no database import —
// which is the point twice over: it is the single place the rule is written, and
// it can be exercised by a plain `node` test (scripts/privacy.test.mjs) instead
// of only in a browser against a live table.
//
// Two functions, because there are two ways a private activity leaks:
//   redactActivities — the row itself, handed to a template or an API client.
//   visitorQuery     — the QUESTION, which leaks the row's numbers even when
//                      the row never leaves the server. See its comment.
// The public heatmap's cutoff date lives here too: see HEATMAP_PUBLIC_BEFORE.
import type { ActivityListRow } from './activities';
import type { ActivityFilterQuery } from './activity-params';
import { bounds, decodePolyline, encodePolyline, mercator } from './route-shape';

// ---------------------------------------------------------------------------
// Redaction — the one gate every visitor-reachable read passes through.
// ---------------------------------------------------------------------------

/**
 * Strip private activities down to what a visitor is allowed to see: which
 * sport it was and which day. No title, no distance, no time of day, no route,
 * no gear, no place.
 *
 * WHY HERE AND NOT IN THE TEMPLATES. There are three renderers for an activity
 * card — the .astro component, the hand-built DOM nodes /activities/all pages
 * in with, and the JSON /api/activities/list hands out — and a rule enforced in
 * three places is a rule that will be enforced in two of them by next year. A
 * row that leaves this module already redacted cannot be leaked by a template
 * that forgets, or by a new endpoint that never knew.
 *
 * FAIL CLOSED, TWICE. `isOwner` defaults to false at every call site below, so
 * a caller that forgets to pass it gets the safe answer rather than the useful
 * one; and only an explicit `private === false` counts as published, so a
 * database that predates migration 0043 (no column, value `undefined`) redacts
 * everything rather than nothing.
 */
export function redactActivities<T extends ActivityListRow>(rows: T[], isOwner: boolean): T[] {
	if (isOwner) return rows;

	return rows.map((row) => (row.private === false ? hideEndpoints(row) : redactOne(row)));
}

/** Build the visitor's row by nulling every field the row has and then putting
 * back the few that are public — rather than listing the ~50 to remove, which
 * is a list that goes stale the first time a column is added to the view. */
function redactOne<T extends ActivityListRow>(row: T): T {
	const blanked = Object.fromEntries(Object.keys(row).map((k) => [k, null]));

	return {
		...blanked,
		id: row.id,
		sport: row.sport,
		local_date: row.local_date,
		// Required by the type and read by callers that expect a number; zero is
		// the only value here that isn't a fact about the activity.
		elapsed_seconds: 0,
		title: '',
		has_streams: false,
		private: true,
		redacted: true,
	} as unknown as T;
}

/**
 * A visitor's version of a query: only the questions a redacted card could
 * already answer.
 *
 * Redacting the rows is not on its own enough, because a filter is a question
 * the database answers about rows the reader can't see. `?distmin=100000`
 * returns the icons of every activity over 100 km; move the bound and the
 * private distance is readable to any precision you like, one request at a
 * time. The same trick reads elevation, duration, exertion, gear and start
 * place, and a stat *sort* leaks the ordering even with no filter set at all.
 *
 * So a visitor's query keeps sport, date range and paging — the two facts a
 * redacted card shows anyway — and is forced back to date order. Everything
 * else is dropped server-side, where a hand-typed URL can't reach around it.
 */
export function visitorQuery(query: ActivityFilterQuery): ActivityFilterQuery {
	return {
		sports: query.sports,
		dateFrom: query.dateFrom,
		dateTo: query.dateTo,
		sort: 'date',
		sortDir: query.sortDir,
	};
}

// ---------------------------------------------------------------------------
// Where a published route starts and ends.
// ---------------------------------------------------------------------------

/**
 * A published activity still starts at a front door. For a visitor, every part
 * of its track inside the map cell holding its start or its finish is cut.
 *
 * CELLS, NOT A RADIUS. Cutting a circle around the start is worse than it looks:
 * a few hundred rides cut at the same circle draw that circle, and its center is
 * the address. A cell of a fixed grid gives away only which cell it was. This is
 * about 1.1 km by 0.85 km in New York.
 *
 * An end near a cell's edge hides the cell across that edge too. Otherwise the
 * route would reappear a few steps from the door.
 */
const CELL_DEG = 0.01;

/** How near to an edge counts: about 440 m by 340 m. */
const EDGE_DEG = 0.004;

type Point = [number, number];

/** Is this point in a cell hidden for one of `ends`? `pad` widens the cells. */
function inEndCell([lat, lng]: Point, ends: Point[], pad = 0): boolean {
	return ends.some((end) =>
		[lat, lng].every((v, axis) => {
			const low = Math.floor((end[axis] - EDGE_DEG) / CELL_DEG) * CELL_DEG;
			const high = (Math.floor((end[axis] + EDGE_DEG) / CELL_DEG) + 1) * CELL_DEG;

			return v >= low - pad && v < high + pad;
		}),
	);
}

/** The parts of a `[lat, lng]` track a visitor may see, in order. */
export function visiblePoints(points: Point[]): Point[] {
	if (points.length === 0) return [];
	const ends = [points[0], points[points.length - 1]];

	return points.filter((p) => !inEndCell(p, ends));
}

/** The visitor's copy of an encoded track, or null when nothing is left of it. */
export function visiblePolyline(polyline: string): string | null {
	const points = visiblePoints(decodePolyline(polyline));

	return points.length > 1 ? encodePolyline(points) : null;
}

/** The visitor's copy of the sample streams. The samples stay aligned: one inside
 *  a hidden cell takes the position of the last visible one, so the chart's
 *  cursor waits at the edge of the visible route. */
export function visitorStreams<T extends { latlng: Point[] | null }>(streams: T): T {
	if (!streams.latlng?.length) return streams;
	const ends = [streams.latlng[0], streams.latlng[streams.latlng.length - 1]];
	let last = streams.latlng.find((p) => !inEndCell(p, ends));

	if (!last) return { ...streams, latlng: null };

	const latlng: Point[] = [];

	for (const p of streams.latlng) {
		if (!inEndCell(p, ends)) last = p;
		latlng.push(last);
	}

	return { ...streams, latlng };
}

/** The box and padding routePath (route-shape.ts) draws every thumbnail into. */
const THUMB_SIZE = 100;

const THUMB_PAD = 6;

/** The thumbnail is drawn to a tenth of a unit, so its cells are cut wider. */
const THUMB_CELL_PAD = 0.001;

type LocatedRow = Partial<
	Record<'start_lat' | 'start_lng' | 'end_lat' | 'end_lng' | 'bbox_w' | 'bbox_s' | 'bbox_e' | 'bbox_n', number | null>
> & { route_path?: string | null; polyline?: string | null };

/** Scale that fits a span into the thumbnail, and where the drawing starts. */
function fit(minX: number, minY: number, maxX: number, maxY: number) {
	const scale = (THUMB_SIZE - 2 * THUMB_PAD) / (Math.max(maxX - minX, maxY - minY) || 1);

	return {
		scale,
		x: (THUMB_SIZE - (maxX - minX) * scale) / 2,
		y: (THUMB_SIZE - (maxY - minY) * scale) / 2,
	};
}

/**
 * The visitor's thumbnail. The stored path is the whole route, so laid over the
 * trimmed map it would put the missing ends back. It is placed on the map again
 * through the row's bounding box, cut by the same cells, and re-fitted: left at
 * its old scale, the empty margin would say how far the hidden part reached.
 */
function visibleThumbnail(row: LocatedRow): string | null {
	const { route_path: path, bbox_w: w, bbox_s: s, bbox_e: e, bbox_n: n } = row;

	if (!path) return null;

	// Without these there is no telling which part is an end.
	if (w == null || s == null || e == null || n == null) return null;

	if (row.start_lat == null || row.start_lng == null || row.end_lat == null || row.end_lng == null) return null;

	const ends: Point[] = [
		[row.start_lat, row.start_lng],
		[row.end_lat, row.end_lng],
	];

	const [minX, minY] = mercator(s, w);
	const [maxX, maxY] = mercator(n, e);
	const box = fit(minX, minY, maxX, maxY);
	const lngPerX = (e - w) / (maxX - minX || 1);
	const latPerY = (n - s) / (maxY - minY || 1);
	const pieces: Point[][] = [[]];

	for (const [, x, y] of path.matchAll(/[ML]\s*(-?[\d.]+)[\s,]+(-?[\d.]+)/g)) {
		const at: Point = [
			n - ((Number(y) - box.y) / box.scale) * latPerY,
			w + ((Number(x) - box.x) / box.scale) * lngPerX,
		];

		if (inEndCell(at, ends, THUMB_CELL_PAD)) pieces.push([]);
		else pieces[pieces.length - 1].push([Number(x), Number(y)]);
	}

	const kept = pieces.filter((piece) => piece.length > 1);
	const around = bounds(kept.flat());

	if (!around) return null;

	// bounds() takes [lat, lng]; here that is [x, y], so s/n are x and w/e are y.
	const next = fit(around.s, around.w, around.n, around.e);

	return kept
		.map((piece) =>
			piece
				.map(([x, y], i) => {
					const px = next.x + (x - around.s) * next.scale;
					const py = next.y + (y - around.w) * next.scale;

					return `${i === 0 ? 'M' : 'L'}${px.toFixed(1)} ${py.toFixed(1)}`;
				})
				.join(' '),
		)
		.join(' ');
}

/** A published row as a visitor gets it: no coordinates, and a route with the
 *  cells around its two ends cut out of both copies. */
export function hideEndpoints<T extends LocatedRow>(row: T): T {
	return {
		...row,
		...('polyline' in row && { polyline: row.polyline ? visiblePolyline(row.polyline) : null }),
		route_path: visibleThumbnail(row),
		start_lat: null,
		start_lng: null,
		end_lat: null,
		end_lng: null,
		bbox_w: null,
		bbox_s: null,
		bbox_e: null,
		bbox_n: null,
	};
}

// ---------------------------------------------------------------------------
// The public heatmap.
// ---------------------------------------------------------------------------

/** First local day a visitor's heatmap leaves out. Every track at once shows
 *  where someone lives and what they do every week, so the public map stops
 *  well short of now, even for activities that are public one at a time. */
export const HEATMAP_PUBLIC_BEFORE = '2022-08-01';

/** May this track be on the visitor's heatmap? The query in listRoutePolylines
 *  asks the database the same thing; this re-checks the rows that came back, so
 *  an edit to that query can't widen the public map. Legs stay out: a leg's own
 *  flag says nothing about its parent's. */
export function onPublicHeatmap(row: { private?: boolean | null; local_date: string; parent_id: number | null }): boolean {
	return row.private === false && row.parent_id === null && row.local_date < HEATMAP_PUBLIC_BEFORE;
}

// ---------------------------------------------------------------------------
// The default on import — migration 0061's backfill, as a function.
// ---------------------------------------------------------------------------

/** Mon–Fri 09:00–17:00 local. Anything overlapping it stays private. */
const WORK_DAYS = [1, 2, 3, 4, 5];

const WORK_START_H = 9;

const WORK_END_H = 17;

/** An activity long enough to swallow a whole work window without either end
 *  landing in one (Mon 17:00 → Tue 09:00) stays private rather than being
 *  reasoned about. */
const TOO_LONG_S = 16 * 3600;

/**
 * What `private` an imported activity gets: public unless it happened during
 * work hours. This is migration 0061's backfill rule applied going forward, so
 * a sync doesn't re-hide everything the backfill published.
 *
 * Overlap, not start time: a ride that starts at 08:30 and ends at 10:15 was a
 * ride during work hours. Only the two endpoints are tested — same as the SQL.
 *
 * Local time, because a run at 06:00 in Tokyo is not a run at 21:00 UTC. An
 * unknown offset, like an unknown anything here, stays private.
 *
 * Holidays and vacation days are not modeled; flip those by hand on the site.
 */
export function defaultPrivate(
	startedAt: string,
	utcOffsetMinutes: number | null | undefined,
	elapsedSeconds: number,
): boolean {
	const start = Date.parse(startedAt);

	if (!Number.isFinite(start) || utcOffsetMinutes === null || utcOffsetMinutes === undefined) return true;

	if (!(elapsedSeconds < TOO_LONG_S)) return true;

	const localStart = start + utcOffsetMinutes * 60_000;

	return [localStart, localStart + elapsedSeconds * 1000].some(inWorkHours);
}

function inWorkHours(ms: number): boolean {
	const t = new Date(ms);
	const hour = t.getUTCHours() + t.getUTCMinutes() / 60 + t.getUTCSeconds() / 3600;

	return WORK_DAYS.includes(t.getUTCDay()) && hour >= WORK_START_H && hour < WORK_END_H;
}
