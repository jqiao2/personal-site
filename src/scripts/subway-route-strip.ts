// A line's route as a strip diagram for /subway's sidebar: its stations one per
// row, the main run down one column and each branch beside it, one column
// further over, joined to the station it leaves from.
//
// The main run is the line's longest run of stations (by hops). Anything left
// hangs off it as a branch: the longest run from where it leaves, its own
// branches a column further again. A branch leaving the upper half of a run is
// listed above its junction, far end first, so it flows down into it (the 5's
// Dyre Av branch into Bronx Park East); one leaving the lower half is listed
// after the junction, flowing out of it; one that comes back to the run further
// down is listed in order just above where it rejoins. A station where two or
// more lines end (ends) is a terminus: a run through it stops there, and the
// rest of the track hangs as branches flowing into it. Given terminals to root it at, the
// strip is a tree instead, terminals on top and every branch below its junction.

// w: how many lines run over it (default 1); parallel edges add up
export type StripEdge = { a: string; b: string; seg: string; w?: number };

export type StripRow = { id: string; col: number };

export type Strip = { rows: StripRow[]; edges: { from: number; to: number; seg: string }[] };

// pos: a station's [east, north], to turn each run north end up (west end, for a
// line that runs more east-west than north-south)
// near: lay branches by where they head and keep a neighborhood's stations
// together (a combined subway view), using pos
export function routeStrip(edges: StripEdge[], roots: string[] = [], pos?: (id: string) => [number, number], ends: string[] = [], near = false): Strip {
	const adj = new Map<string, string[]>(), weight = new Map<string, number>();
	const pair = (u: string, v: string) => (u < v ? u + '|' + v : v + '|' + u);

	for (const e of edges) {
		weight.set(pair(e.a, e.b), (weight.get(pair(e.a, e.b)) ?? 0) + (e.w ?? 1));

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

	const dist = (u: string, v: string) => {
		const [e0, n0] = pos!(u), [e1, n1] = pos!(v);

		return Math.hypot(e1 - e0, n1 - n0);
	};

	function lay(path: string[], col: number): StripRow[] {
		for (const id of path) used.add(id);
		const out: StripRow[] = [], into = new Map<number, StripRow[][]>(), trail = new Map<number, StripRow[][]>();
		const put = (m: Map<number, StripRow[][]>, k: number, sub: StripRow[]) => m.set(k, [...(m.get(k) ?? []), sub]);

		// which way the run reads: a branch whose far end lies any way up the run
		// flows down into its junction (the 1's Van Cortlandt Park branch into 96
		// St); one heading down it follows the junction, wherever along the run it
		// leaves (the B's Brighton branch from Atlantic Av)
		const [ea, na] = pos ? pos(path[0]) : [0, 0], [ez, nz] = pos ? pos(path.at(-1)!) : [0, 0], tall = Math.abs(nz - na) >= Math.abs(ez - ea);

		const upstream = (far: string, at: string) => {
			const [ef, nf] = pos!(far), [ej, nj] = pos!(at);

			return (tall ? (nf - nj) * (na - nz) : (ef - ej) * (ea - ez)) > 0;
		};

		// the stations right after i that are far nearer it than a branch's first
		// station (East Broadway, a block from Delancey St): the branch comes after
		// them, so the neighborhood stays together
		const cluster = (i: number, first: string) => {
			let k = i;

			while (k + 1 < path.length && dist(path[i], path[k + 1]) < dist(path[i], first) / 8) k++;

			return k;
		};

		// a loop that leaves by a long hop (over the Manhattan Bridge) keeps its first
		// station beside the junction it leaves from (Grand St by B'way-Lafayette)
		const reach = (i: number) => Math.max(...[path[i - 1], path[i + 1]].flatMap((v) => (v ? [dist(path[i], v)] : [])));

		path.forEach((id, i) => {
			const above: StripRow[][] = [];

			// loops that rejoin here, in order down into the station (Coney Island)
			for (const sub of into.get(i) ?? []) out.push(...sub);

			for (const nb of adj.get(id) ?? []) {
				if (used.has(nb)) continue;
				const run = farthest(nb);

				// a branch that comes back to the run further on is a loop: it reads in
				// order down into where it rejoins (N Q R W: the R's Montague tunnel from
				// Canal St down into DeKalb Av; the Q's Brighton line from Atlantic Av
				// down into Coney Island). If its first station is a neighbor of the
				// junction, that one stays beside it (B D F M's Grand St by B'way-Lafayette)
				const back = (adj.get(run.at(-1)!) ?? []).map((v) => path.indexOf(v)).filter((j) => j >= 0 && j !== i);
				const sub = lay(run, col + 1);

				if (back.length && Math.max(...back) > i) {
					const head = near && pos && sub[0].id === nb && run.length > 1 && dist(nb, run[1]) > 1.5 * reach(i) && Math.max(...back) > i + 1 ? 1 : 0;

					if (head) put(trail, i - 0.5, sub.slice(0, 1));
					put(into, Math.max(...back), sub.slice(head));
				} else {
					const k = near && pos ? cluster(i, nb) : i;

					if (back.length || (k === i && (near && pos ? upstream(run.at(-1)!, id) : i < path.length / 2))) above.push(sub);
					else put(trail, k, sub);
				}
			}

			for (const sub of above) out.push(...sub.reverse());
			out.push({ id, col });

			for (const k of [i - 0.5, i]) for (const sub of trail.get(k) ?? []) out.push(...sub);
		});

		return out;
	}

	const rows: StripRow[] = [];

	// a piece with terminals in it hangs from them as a tree: the terminals on
	// top, then the track the most lines share, so the trunk is the tree's spine
	// and a one-line connector never stands in for it (fewest stops from a
	// terminal breaks ties). At each junction the shorter branches come first, a
	// column over, and the longest carries on down the junction's own column. Track
	// closing a loop is left to stripPaths to route around.
	const tops = roots.filter((r) => adj.has(r));
	const kids = new Map<string, string[]>(), depth = new Map(tops.map((r) => [r, 0]));

	for (const r of tops) used.add(r);

	for (;;) {
		let best: [string, string] | null = null, bw = -1, bd = Infinity;

		for (const u of depth.keys()) {
			for (const v of adj.get(u) ?? []) {
				const w = weight.get(pair(u, v))!, d = depth.get(u)!;

				if (used.has(v) || w < bw || (w === bw && d >= bd)) continue;
				[best, bw, bd] = [[u, v], w, d];
			}
		}

		if (!best) break;
		const [u, v] = best;
		used.add(v);
		depth.set(v, bd + 1);
		kids.set(u, [...(kids.get(u) ?? []), v]);
	}

	const height = new Map<string, number>();

	const tall = (u: string): number => {
		if (!height.has(u)) height.set(u, 1 + Math.max(0, ...(kids.get(u) ?? []).map(tall)));

		return height.get(u)!;
	};

	// a branch's far end: down its tallest kids
	const far = (u: string): string => {
		const ks = kids.get(u) ?? [];

		return ks.length ? far(ks.reduce((p, q) => (tall(q) > tall(p) ? q : p))) : u;
	};

	// how far east a station is, for a tree that runs west to east from its first
	// terminal to its farthest station (the LIRR's); a north-south tree (NJ
	// Transit's, Metro-North's) keeps every branch below its junction
	let along: (id: string) => number = () => 0;

	if (pos && tops.length) {
		const [e0, n0] = pos(tops[0]), [e1, n1] = pos(far(tops[0]));

		if (Math.abs(e1 - e0) > Math.abs(n1 - n0)) along = (id) => (pos(id)[0] - e0) * Math.sign(e1 - e0);
	}

	const sorted = (u: string) => (kids.get(u) ?? []).toSorted((p, q) => tall(p) - tall(q));

	const below = (u: string, col: number, out: StripRow[], skip: string[] = []) => {
		const ks = sorted(u);

		ks.forEach((k, i) => {
			if (!skip.includes(k)) hang(k, i === ks.length - 1 ? col : col + 1, out);
		});
	};

	// a branch with no branches of its own
	const plain = (u: string): boolean => (kids.get(u) ?? []).length <= 1 && (kids.get(u) ?? []).every(plain);

	// a plain branch whose far end lies back up the run from its junction (Long
	// Island City from Woodside, Atlantic Terminal from Jamaica) is listed above
	// the junction, far end first, flowing down into it; the rest hang below (a
	// branch that branches again would read upside down turned over)
	const hang = (u: string, col: number, out: StripRow[]) => {
		const back = sorted(u).slice(0, -1).filter((k) => plain(k) && along(far(k)) < along(u));

		for (const k of back) {
			const sub: StripRow[] = [];
			hang(k, col + 1, sub);
			out.push(...sub.reverse());
		}

		out.push({ id: u, col });
		below(u, col, out, back);
	};

	// the first terminal heads the strip, the others just under it a column over
	// (Grand Central beside Penn), each joining the tree further down
	if (tops.length) {
		rows.push({ id: tops[0], col: 0 });

		for (const r of tops.slice(1)) hang(r, 1, rows);
		below(tops[0], 0, rows);
	}

	// one run per connected piece (a line with a gap draws as two)
	for (const start of adj.keys()) {
		if (used.has(start)) continue;
		const end = farthest(start).at(-1)!;
		let main = farthest(end);

		// a run that ends on a loop goes on round it (AirTrain JFK's terminals), so
		// the loop reads in order and only the track closing it takes a column
		for (let side = 0; side < 2; side++) {
			for (const id of main) used.add(id);
			const next = (adj.get(main.at(-1)!) ?? []).find((v) => !used.has(v));
			const more = next ? farthest(next) : [];

			for (const id of main) used.delete(id);
			main = [...main, ...more].reverse();
		}

		if (pos) {
			const [e0, n0] = pos(main[0]), [e1, n1] = pos(main.at(-1)!);

			if (Math.abs(n1 - n0) >= Math.abs(e1 - e0) ? n1 > n0 : e1 < e0) main.reverse();
		}

		// a terminus the run passes through ends it: the track beyond comes back as
		// branches flowing into the terminus (the Brighton line into Coney Island)
		const k = main.findIndex((id, i) => i > 0 && i < main.length - 1 && ends.includes(id));

		if (k > 0) main = k >= main.length / 2 ? main.slice(0, k + 1) : main.slice(k);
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
