// /subway's ride picking: two stations in, every line that runs between them
// out, each with the segments a ride on it covers.
//
// A subway ride is on ONE service, the way a rider thinks of it: "the 2 from
// 96 St to Chambers". Its segments are the shortest run in miles over that
// service's own segments, so an express takes its express track and a
// branching line takes the branch that reaches the other station. A trip with
// a change of trains is two rides, logged one after the other.
//
// A regional ride is on a railroad ("the LIRR from Jamaica to Ronkonkoma"):
// the generator gives shared trunk track to one line only, so the Ronkonkoma
// Branch's own segments stop at Hicksville and a per-line ride could not reach
// Jamaica. Over the whole railroad's track it can.
import { SEGMENTS, SERVICES, STATIONS } from './subway-data.js';
import { MILES } from './subway-miles.js';
import { RR_LINES, RR_SEGS, RR_STATIONS } from './regional-rail.js';

export type RideLine = { key: string; label: string; color: string; regional: boolean };

export type Ride = { line: RideLine; segs: string[]; stops: string[]; mi: number };

type Edge = { to: string; seg: string; mi: number };

// line key -> station -> edges. Station ids are strings here ("118", "li:12").
const graphs = new Map<string, Map<string, Edge[]>>();

const lines = new Map<string, RideLine>();

function add(key: string, a: string, b: string, seg: string, mi: number) {
	let g = graphs.get(key);

	if (!g) graphs.set(key, (g = new Map()));

	for (const [u, v] of [[a, b], [b, a]]) {
		const es = g.get(u) ?? [];
		es.push({ to: v, seg, mi });
		g.set(u, es);
	}
}

for (const sv of SERVICES) lines.set(sv.svc, { key: sv.svc, label: sv.svc, color: sv.color, regional: false });

for (const sg of SEGMENTS) add(sg.svc, String(sg.a), String(sg.b), sg.id, MILES[sg.id] ?? 0);

const rrLine = Object.fromEntries(RR_LINES.map((l) => [l.id, l]));

for (const l of RR_LINES) if (!lines.has('rr:' + l.railroad)) lines.set('rr:' + l.railroad, { key: 'rr:' + l.railroad, label: l.railroad, color: l.color, regional: true });

for (const sg of RR_SEGS) add('rr:' + rrLine[sg.l].railroad, sg.a, sg.b, sg.id, sg.mi);

const rrSegLine = Object.fromEntries(RR_SEGS.map((sg) => [sg.id, rrLine[sg.l]]));

// a regional ride wears the color of the line most of its stretches belong to
function rrColor(segs: string[], fallback: string) {
	const n = new Map<string, number>();

	for (const id of segs) n.set(rrSegLine[id].color, (n.get(rrSegLine[id].color) ?? 0) + 1);

	return [...n].sort((a, b) => b[1] - a[1])[0]?.[0] ?? fallback;
}

// subway services in the MTA's own order, then the regional lines
const order = [...lines.keys()];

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
		if (!g.has(a) || !g.has(b)) continue;
		const p = shortest(g, a, b);

		const line = lines.get(key)!;

		if (p) out.push({ line: line.regional ? { ...line, color: rrColor(p.segs, line.color) } : line, ...p });
	}

	// near-equal miles (the A and C down 8 Av) keep the MTA's order
	return out.sort((x, y) => (Math.abs(x.mi - y.mi) > 0.05 * Math.min(x.mi, y.mi) ? x.mi - y.mi : order.indexOf(x.line.key) - order.indexOf(y.line.key)));
}
