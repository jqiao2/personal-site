// A line's route as a strip diagram for /subway's sidebar: its stations one per
// row, the main run down one column and each branch beside it, one column
// further over, joined to the station it leaves from.
//
// The main run is the line's longest run of stations (by hops). Anything left
// hangs off it as a branch: the longest run from where it leaves, its own
// branches a column further again. A branch leaving the upper half of a run is
// listed above its junction, far end first, so it flows down into it (the 5's
// Dyre Av branch into Bronx Park East); one leaving the lower half is listed
// after the junction, flowing out of it.

export type StripEdge = { a: string; b: string; seg: string };

export type StripRow = { id: string; col: number };

export type Strip = { rows: StripRow[]; edges: { from: number; to: number; seg: string }[] };

export function routeStrip(edges: StripEdge[]): Strip {
	const adj = new Map<string, string[]>();

	for (const e of edges) {
		for (const [u, v] of [[e.a, e.b], [e.b, e.a]]) {
			const n = adj.get(u) ?? [];
			n.push(v);
			adj.set(u, n);
		}
	}

	const used = new Set<string>();

	// the farthest node from `from` over unused nodes, and the run to it
	function farthest(from: string): string[] {
		const prev = new Map<string, string | null>([[from, null]]), queue = [from];
		let last = from;

		while (queue.length) {
			const u = queue.shift()!;
			last = u;

			for (const v of adj.get(u) ?? []) {
				if (prev.has(v) || used.has(v)) continue;
				prev.set(v, u);
				queue.push(v);
			}
		}

		const path: string[] = [];

		for (let at: string | null = last; at !== null; at = prev.get(at)!) path.push(at);

		return path.reverse();
	}

	function lay(path: string[], col: number): StripRow[] {
		for (const id of path) used.add(id);
		const out: StripRow[] = [];

		path.forEach((id, i) => {
			const subs: StripRow[][] = [];

			for (const nb of adj.get(id) ?? []) {
				if (!used.has(nb)) subs.push(lay(farthest(nb), col + 1));
			}

			if (i < path.length / 2) {
				for (const sub of subs) out.push(...sub.reverse());
				out.push({ id, col });
			} else {
				out.push({ id, col });

				for (const sub of subs) out.push(...sub);
			}
		});

		return out;
	}

	const rows: StripRow[] = [];

	// one run per connected piece (a line with a gap draws as two)
	for (const start of adj.keys()) {
		if (used.has(start)) continue;
		const end = farthest(start).at(-1)!, main = farthest(end);
		rows.push(...lay(main, 0));
	}

	const at = new Map(rows.map((r, i) => [r.id, i]));

	return { rows, edges: edges.flatMap((e) => (at.has(e.a) && at.has(e.b) ? [{ from: at.get(e.a)!, to: at.get(e.b)!, seg: e.seg }] : [])) };
}

// Each edge of a strip as an SVG path. An edge within one column is a straight
// drop; one between columns is an elbow: it runs down a column and turns into
// the other on a rounded corner, never a diagonal. The run goes down the
// branch's own column when that is clear, else down the other end's, else down
// the nearest clear column beyond both, so it never passes through a station or
// along another run it does not share a station with.
export type StripPaths = { d: string[]; cols: number };

export function stripPaths(strip: Strip, dim: { row: number; col: number; left: number }): StripPaths {
	const { rows, edges } = strip, R = Math.min(dim.col, dim.row / 2);
	const x = (col: number) => dim.left + col * dim.col, y = (i: number) => i * dim.row + dim.row / 2;
	const runs: { col: number; lo: number; hi: number; from: number; to: number; straight: boolean }[] = [];

	const clear = (col: number, from: number, to: number) => {
		const lo = Math.min(from, to), hi = Math.max(from, to);

		for (let i = lo + 1; i < hi; i++) if (rows[i].col === col) return false;

		// two elbows out of one station may share a column for a stretch (a fork); an
		// elbow never runs along a straight run, which would hide where it joins
		return !runs.some((r) => r.col === col && r.lo < hi && lo < r.hi && (r.straight || ![r.from, r.to].some((n) => (n === from || n === to) && rows[n].col === col)));
	};

	let cols = Math.max(0, ...rows.map((r) => r.col)) + 1;
	const d: string[] = Array.from({ length: edges.length });

	// straight runs first, so elbows route around them; short elbows before long
	const order = edges.map((_, i) => i).sort((p, q) => {
		const span = (i: number) => (rows[edges[i].from].col === rows[edges[i].to].col ? 0 : 1) * 1e6 + Math.abs(edges[i].from - edges[i].to);

		return span(p) - span(q);
	});

	const done = new Map<string, string>();

	for (const i of order) {
		let { from, to } = edges[i];

		if (from > to) [from, to] = [to, from];

		// parallel lines between the same two stations draw as one
		if (done.has(`${from}-${to}`)) {
			d[i] = done.get(`${from}-${to}`)!;
			continue;
		}

		const a = rows[from].col, b = rows[to].col;
		const lanes = a === b ? [a] : [Math.max(a, b), Math.min(a, b)];
		let lane = lanes.find((c) => clear(c, from, to));

		// else the nearest column out past it that is clear for the whole run,
		// so loops over different stretches share one column
		if (lane === undefined) {
			lane = Math.max(a, b) + 1;

			while (!clear(lane, from, to)) lane++;
			cols = Math.max(cols, lane + 1);
		}

		runs.push({ col: lane, lo: from, hi: to, from, to, straight: a === b && lane === a });
		const ya = y(from), yb = y(to), r = Math.min(R, (yb - ya) / 2);
		let path = `M${x(a)} ${ya}`;

		if (lane !== a) path += ` Q${x(lane)} ${ya} ${x(lane)} ${ya + r}`;
		path += ` L${x(lane)} ${lane === b ? yb : yb - r}`;

		if (lane !== b) path += ` Q${x(lane)} ${yb} ${x(b)} ${yb}`;
		d[i] = path;
		done.set(`${from}-${to}`, path);
	}

	return { d, cols };
}
