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
