// /subway's ride picking: two stations in, every line that runs between them
// out, each with the segments a ride on it covers.
//
// A subway ride is on ONE service, the way a rider thinks of it: "the 2 from
// 96 St to Chambers". Its segments are the shortest run in miles over that
// service's own segments, so an express takes its express track and a
// branching line takes the branch that reaches the other station. A trip with
// a change of trains is two rides, logged one after the other.
//
// A regional ride is on one line too ("the Ronkonkoma Branch from Penn Station
// to Hicksville"), over that line's route (lineRoute below: its own segments,
// with the holes the generator leaves on shared trunks filled). Two stations
// no one line joins fall back to the whole railroad's track.
import { SEGMENTS, SERVICES, STATIONS } from './subway-data.js';
import { MILES } from './subway-miles.js';
import { RR_LINES, RR_SEGS, RR_STATIONS } from './regional-rail.js';

/** `rr`: the regional line's id ("PW"), when the ride is on one line. */
export type RideLine = { key: string; label: string; color: string; regional: boolean; rr?: string };

export type Ride = { line: RideLine; segs: string[]; stops: string[]; mi: number };

type Edge = { to: string; seg: string; mi: number };

// line key -> station -> edges. Station ids are strings here ("118", "li:12").
const graphs = new Map<string, Map<string, Edge[]>>();

const lines = new Map<string, RideLine>();

// d: a one-way segment's direction (1: a to b only, -1: b to a only), as AirTrain
// JFK runs round its terminals: Jamaica to Terminal 8 goes by every other terminal
const ways = (a: string, b: string, d?: number) => (d === 1 ? [[a, b]] : d === -1 ? [[b, a]] : [[a, b], [b, a]]);

function add(key: string, a: string, b: string, seg: string, mi: number, d?: number) {
	let g = graphs.get(key);

	if (!g) graphs.set(key, (g = new Map()));

	for (const [u, v] of ways(a, b, d)) {
		const es = g.get(u) ?? [];
		es.push({ to: v, seg, mi });
		g.set(u, es);
	}
}

for (const sv of SERVICES) lines.set(sv.svc, { key: sv.svc, label: sv.svc, color: sv.color, regional: false });

for (const sg of SEGMENTS) add(sg.svc, String(sg.a), String(sg.b), sg.id, MILES[sg.id] ?? 0);

const rrLine = Object.fromEntries(RR_LINES.map((l) => [l.id, l]));

// The lines a rider picks, rows in the sidebar: every regional line but the
// LIRR's City Terminal Zone. The LIRR's lines are its timetables' branches, and
// each branch's timetable runs through to Penn, Grand Central or Atlantic
// Terminal; the zone is only the stretch west of Jamaica they share, which
// lineRoute adds to each branch.
export const BRANCHES = RR_LINES.filter((l) => l.id !== 'CTZ');

for (const l of RR_LINES) if (!lines.has('rr:' + l.railroad)) lines.set('rr:' + l.railroad, { key: 'rr:' + l.railroad, label: l.railroad, color: l.color, regional: true });

for (const sg of RR_SEGS) add('rr:' + rrLine[sg.l].railroad, sg.a, sg.b, sg.id, sg.mi, sg.d);

const rrSegLine = Object.fromEntries(RR_SEGS.map((sg) => [sg.id, rrLine[sg.l]]));

// a regional ride wears the color of the line most of its stretches belong to
function rrColor(segs: string[], fallback: string) {
	const n = new Map<string, number>();

	for (const id of segs) n.set(rrSegLine[id].color, (n.get(rrSegLine[id].color) ?? 0) + 1);

	return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
}

// subway services in the MTA's own order, then the regional lines in the generator's
const order = [...lines.keys(), ...RR_LINES.map((l) => 'rl:' + l.id)];

// SAFETY: both lists map an id to its name string; fromEntries only loses the key type.
export const stationName = Object.fromEntries([...STATIONS.map((s) => [String(s.id), s.name]), ...RR_STATIONS.map((s) => [s.id, s.name])]) as Record<string, string>;

function shortest(g: Map<string, Edge[]>, from: string, to: string) {
	const dist = new Map([[from, 0]]), prev = new Map<string, { at: string; seg: string }>(), done = new Set<string>();

	for (;;) {
		let u: string | null = null, best = Infinity;

		for (const [n, d] of dist) {
			if (!done.has(n) && d < best) { u = n; best = d; }
		}

		if (u === null) return null;

		if (u === to) break;
		done.add(u);

		for (const e of g.get(u) ?? []) {
			const d = best + e.mi;

			if (d < (dist.get(e.to) ?? Infinity)) { dist.set(e.to, d); prev.set(e.to, { at: u, seg: e.seg }); }
		}
	}

	const segs: string[] = [], stops = [to];

	for (let at = to; at !== from;) {
		const p = prev.get(at)!;
		segs.push(p.seg);
		stops.push(p.at);
		at = p.at;
	}

	return { segs: segs.reverse(), stops: stops.reverse(), mi: dist.get(to)! };
}

/** Every line with track between the two stations, shortest ride first. */
export function ridesBetween(from: number | string, to: number | string): Ride[] {
	const a = String(from), b = String(to);

	if (a === b) return [];
	const out: Ride[] = [];

	for (const [key, g] of graphs) {
		if (key.startsWith('rr:') || !g.has(a) || !g.has(b)) continue;
		const p = shortest(g, a, b);

		if (p) out.push({ line: lines.get(key)!, ...p });
	}

	// regional: every line whose route joins the two, else the railroad's track
	for (const [key, g] of graphs) {
		if (!key.startsWith('rr:') || !g.has(a) || !g.has(b)) continue;
		const railroad = key.slice(3), before = out.length;

		for (const l of BRANCHES) {
			if (l.railroad !== railroad) continue;
			const lg = lineGraph(l.id);

			if (!lg.has(a) || !lg.has(b)) continue;
			const p = shortest(lg, a, b);

			if (p) out.push({ line: { key: 'rl:' + l.id, label: l.name, color: l.color, regional: true, rr: l.id }, ...p });
		}

		if (out.length > before) continue;
		const p = shortest(g, a, b), line = lines.get(key)!;

		if (p) out.push({ line: { ...line, color: rrColor(p.segs, line.color) }, ...p });
	}

	// near-equal miles (the A and C down 8 Av) keep the MTA's order
	return out.sort((x, y) => (Math.abs(x.mi - y.mi) > 0.05 * Math.min(x.mi, y.mi) ? x.mi - y.mi : order.indexOf(x.line.key) - order.indexOf(y.line.key)));
}

// ---- a regional line's whole route, for the sidebar's highlight ----
// A line's own segments have holes: where several of a railroad's lines share
// a trunk, the generator's station walk may leave a stretch on one line's
// segments only (the Ronkonkoma Branch's run from Jamaica to Hicksville). Each
// hole is filled with the railroad's shortest track between the pieces, and a
// LIRR branch through Jamaica (the GTFS cuts its trips there) runs on through
// the City Terminal Zone to Penn Station, Grand Central and Atlantic Terminal,
// as its timetable does.
const CITY = 'CTZ', JAMAICA = 'li:102';

/** Shortest path from any of `from` to any of `to` over graph g. */
function link(g: Map<string, Edge[]>, from: Set<string>, to: Set<string>) {
	const dist = new Map([...from].map((n) => [n, 0])), prev = new Map<string, { at: string; seg: string }>(), done = new Set<string>();

	for (;;) {
		let u: string | null = null, best = Infinity;

		for (const [n, d] of dist) if (!done.has(n) && d < best) { u = n; best = d; }

		if (u === null) return null;

		if (to.has(u)) {
			const segs: string[] = [];

			for (let at = u; !from.has(at); at = prev.get(at)!.at) segs.push(prev.get(at)!.seg);

			return { segs, mi: best };
		}

		done.add(u);

		for (const e of g.get(u) ?? []) if (best + e.mi < (dist.get(e.to) ?? Infinity)) { dist.set(e.to, best + e.mi); prev.set(e.to, { at: u, seg: e.seg }); }
	}
}

const byId = Object.fromEntries(RR_SEGS.map((sg) => [sg.id, sg]));

/** A line's segments with the holes between its pieces filled by its railroad's track. */
function filled(railroad: string, own: typeof RR_SEGS) {
	const g = graphs.get('rr:' + railroad)!;
	const segs = new Set(own.map((sg) => sg.id));

	// pieces of the line: stations joined by its segments
	const parent = new Map<string, string>();

	const find = (x: string): string => {
		const p = parent.get(x) ?? x;

		if (p === x) return x;
		const r = find(p);
		parent.set(x, r);

		return r;
	};

	for (const sg of own) parent.set(find(sg.a), find(sg.b));

	const pieces = new Map<string, Set<string>>();

	for (const sg of own) {
		for (const s of [sg.a, sg.b]) {
			const r = find(s);

			if (!pieces.has(r)) pieces.set(r, new Set());
			pieces.get(r)!.add(s);
		}
	}

	// grow from the biggest piece, joining the nearest other piece each time
	const rest = [...pieces.values()].sort((a, b) => b.size - a.size), reached = new Set(rest.shift());

	while (rest.length) {
		const p = link(g, reached, new Set(rest.flatMap((r) => [...r])));

		// a hole longer than this is two services, not a gap in one (Montclair-Boonton's);
		// a LIRR branch's never is: its timetable runs through to the city (the
		// Montauk Branch's own track starts at Babylon, 23 miles out)
		if (!p || (p.mi > 15 && railroad !== 'LIRR')) break;
		const end = byId[p.segs[0]], at = rest.findIndex((r) => r.has(end.a) || r.has(end.b));

		for (const s of p.segs) { segs.add(s); reached.add(byId[s].a); reached.add(byId[s].b); }

		for (const s of rest.splice(at, 1)[0]) reached.add(s);
	}

	return segs;
}

const routes = new Map<string, { segs: string[]; sts: string[] }>();

/** A regional line's route: its segments, holes filled, and the stations on it. */
export function lineRoute(id: string) {
	const hit = routes.get(id);

	if (hit) return hit;
	const line = rrLine[id], own = RR_SEGS.filter((sg) => sg.l === id);
	let segs = filled(line.railroad, own);

	// every branch's timetable through Jamaica serves all three terminals, even one
	// whose own track already reaches Penn (the Ronkonkoma Branch's) or only reaches
	// Jamaica once its holes are filled (the Montauk Branch's)
	if (line.railroad === 'LIRR' && id !== CITY && [...segs].some((s) => byId[s].a === JAMAICA || byId[s].b === JAMAICA)) segs = filled(line.railroad, [...own, ...RR_SEGS.filter((sg) => sg.l === CITY)]);

	const out = { segs: [...segs], sts: [...new Set([...segs].flatMap((s) => [byId[s].a, byId[s].b]))] };
	routes.set(id, out);

	return out;
}

const lineGraphs = new Map<string, Map<string, Edge[]>>();

/** A regional line's route as a ride graph. */
function lineGraph(id: string) {
	let g = lineGraphs.get(id);

	if (g) return g;
	lineGraphs.set(id, (g = new Map()));
	const byId = Object.fromEntries(RR_SEGS.map((sg) => [sg.id, sg]));

	for (const seg of lineRoute(id).segs) {
		const sg = byId[seg];

		for (const [u, v] of ways(sg.a, sg.b, sg.d)) {
			const es = g.get(u) ?? [];
			es.push({ to: v, seg, mi: sg.mi });
			g.set(u, es);
		}
	}

	return g;
}
