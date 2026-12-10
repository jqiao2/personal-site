// Several subway services drawn as one network, for /subway's combined strips: a
// trunk's (N Q R W) or the whole system's. Services that run between the same two
// stations share one edge, weighed by how many do. An express hop is left out
// where a local run covers the same stretch (the 2 and 3 from 96 St to 72 St,
// beside the 1), the way the single-line strips leave out skip-stops; its
// segments ride along on the local edges it passes over, so a ride or a ridden
// mark on the express still lights that stretch.

export type CombinedSeg = { id: string; svc: string; a: number; b: number };

// segs: the services' own segments between the two stations; over: express
// segments that run past this stretch without stopping
export type CombinedEdge = { a: string; b: string; seg: string; w: number; svcs: string[]; segs: string[]; over: string[] };

// how far a local run may stray and still count as the express's own stretch: at
// most this many hops, every stop on it between the express's two ends and no
// further off the straight line joining them than this share of its length (so
// the R's Montague tunnel never stands in for the Q over the Manhattan Bridge)
const MAX_HOPS = 16, MAX_OFF = 0.2;

// a shuttle is its own tunnel, however close the 7 runs beside it under 42 St
const OWN_TRACK = new Set(['S']);

// pos: a station's position on any flat plane, to measure detours
export function combineServices(segs: CombinedSeg[], pos: (id: string) => [number, number]): CombinedEdge[] {
	const pair = (u: string, v: string) => (u < v ? u + '|' + v : v + '|' + u);
	const byPair = new Map<string, CombinedEdge>();

	for (const sg of segs) {
		const a = String(sg.a), b = String(sg.b), k = pair(a, b);
		const e = byPair.get(k) ?? { a, b, seg: sg.id, w: 0, svcs: [], segs: [], over: [] };
		e.segs.push(sg.id);

		if (!e.svcs.includes(sg.svc)) e.svcs.push(sg.svc);
		e.w = e.svcs.length;
		byPair.set(k, e);
	}

	// each service's own track: a local run must be one service's stops in a row
	// (the 1's, under the 2 and 3), not a way round over other lines' track (the
	// M's turn off 53 St is no local stop for the E)
	const runs = new Map<string, Map<string, Set<string>>>();

	for (const sg of segs) {
		const g = runs.get(sg.svc) ?? new Map<string, Set<string>>();

		for (const [u, v] of [[String(sg.a), String(sg.b)], [String(sg.b), String(sg.a)]]) {
			if (!g.has(u)) g.set(u, new Set());
			g.get(u)!.add(v);
		}

		runs.set(sg.svc, g);
	}

	const dist = (u: string, v: string) => {
		const [x0, y0] = pos(u), [x1, y1] = pos(v);

		return Math.hypot(x1 - x0, y1 - y0);
	};

	// the fewest-hop run from a to b on one service's track, without the a–b edge itself
	function around(adj: Map<string, Set<string>>, a: string, b: string): string[] | null {
		const prev = new Map<string, string | null>([[a, null]]);
		let ring = [a];

		for (let hop = 0; hop < MAX_HOPS && ring.length; hop++) {
			const next: string[] = [];

			for (const u of ring) {
				for (const v of adj.get(u) ?? []) {
					if (prev.has(v) || (u === a && v === b)) continue;
					prev.set(v, u);

					if (v === b) {
						const path: string[] = [];

						for (let at: string | null = b; at !== null; at = prev.get(at)!) path.push(at);

						return path.reverse();
					}

					next.push(v);
				}
			}

			ring = next;
		}

		return null;
	}

	// a run that stays between a and b, close to the straight line joining them,
	// over stretches still drawn
	function local(a: string, b: string): string[] | null {
		const [x0, y0] = pos(a), [x1, y1] = pos(b), dx = x1 - x0, dy = y1 - y0, l2 = dx * dx + dy * dy;

		if (!l2) return null;

		for (const g of runs.values()) {
			if (!g.has(a) || !g.has(b)) continue;
			const path = around(g, a, b);

			if (!path) continue;

			const inside = path.slice(1, -1).every((id) => {
				const [x, y] = pos(id), t = ((x - x0) * dx + (y - y0) * dy) / l2;

				return t > -0.05 && t < 1.05 && Math.abs((x - x0) * dy - (y - y0) * dx) / l2 <= MAX_OFF;
			});

			if (inside && path.slice(1).every((v, i) => byPair.has(pair(path[i], v)))) return path;
		}

		return null;
	}

	// the longest hops first, so an express is folded onto the local run under it
	// before that run's own stretches are looked at
	const edges = [...byPair.values()].sort((p, q) => dist(q.a, q.b) - dist(p.a, p.b));

	for (const e of edges) {
		const path = e.svcs.some((v) => OWN_TRACK.has(v)) ? null : local(e.a, e.b);

		if (!path) continue;

		// gone: its services and segments go to the edges of the run that covers it
		byPair.delete(pair(e.a, e.b));

		for (let i = 1; i < path.length; i++) {
			const on = byPair.get(pair(path[i - 1], path[i]))!;
			on.over.push(...e.segs, ...e.over);

			for (const v of e.svcs) if (!on.svcs.includes(v)) on.svcs.push(v);
			on.w = on.svcs.length;
		}
	}

	return [...byPair.values()];
}

// Stations where two or more of the services end (Coney Island for the N and Q,
// or the D and F): a combined strip ends its run there rather than going on
// through it and back up another line.
export function sharedTermini(segs: CombinedSeg[]): string[] {
	const degree = new Map<string, Map<string, Set<string>>>();

	for (const sg of segs) {
		const g = degree.get(sg.svc) ?? new Map<string, Set<string>>();

		for (const [u, v] of [[String(sg.a), String(sg.b)], [String(sg.b), String(sg.a)]]) g.set(u, (g.get(u) ?? new Set()).add(v));
		degree.set(sg.svc, g);
	}

	const ends = new Map<string, number>();

	for (const g of degree.values()) for (const [id, nb] of g) if (nb.size === 1) ends.set(id, (ends.get(id) ?? 0) + 1);

	return [...ends].flatMap(([id, n]) => (n >= 2 ? [id] : []));
}
