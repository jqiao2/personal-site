// The commuter, PATH, airport train and ferry lines on /subway's map: PATH, NJ
// Transit rail, Metro-North, the LIRR, AirTrain JFK, AirTrain Newark, NYC Ferry
// and the Staten Island Ferry, logged like the
// subway (ferries: see 3b below). Each line is cut into
// station-to-station segments (id "<line>|<station>|<station>"), so a ride is
// marked per line, the way the subway's are per service.
//
// Run with: node scripts/generate-regional-rail.mjs
// (OSM_CACHE=<dir> reads/writes <dir>/<relation>.json instead of refetching.)
//
// Track is OpenStreetMap, the same source as the subway (generate-subway-geo.mjs):
// each line's route relation, fetched whole from the OSM API. The relation ids
// are pinned below; Overpass would find them by tag, but it resets connections
// from some networks, and a line's relation rarely changes id.
//
// Stations come from each railroad's own GTFS: OSM's commuter relations mostly
// list no stops at all. A line's stations are the ones its GTFS routes serve
// (route_id, short or long name, as listed below), snapped onto its rails.
//
// Lines sharing track (the LIRR's branches into Penn, NEC under the North Jersey
// Coast, PATH's tunnels) are fanned side by side with the subway's bundler
// (subway-bundles.mjs), in the order listed below.

import { execFileSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { sectionLines } from "./subway-bundles.mjs";

const OUT = path.join(fileURLToPath(new URL(".", import.meta.url)), "..", "src", "scripts", "regional-rail.js");

const FEEDS = {
  PATH: "https://files.mobilitydatabase.org/mdb-517/latest.zip",
  "NJ Transit": "https://files.mobilitydatabase.org/mdb-509/latest.zip", // NJT's own needs a developer login
  "Metro-North": "https://rrgtfsfeeds.s3.amazonaws.com/gtfsmnr.zip",
  LIRR: "https://rrgtfsfeeds.s3.amazonaws.com/gtfslirr.zip",
};

// [code, railroad, line, color, OSM relation ids, GTFS routes]. Colors are each
// railroad's own (NJ Transit, Metro-North and the LIRR draw in one color each:
// ONE_COLOR in step 4).
const LINES = [
  ["P-NWK", "PATH", "Newark–World Trade Center", "#d93a30", [1468867, 7943864], ["862"]],
  ["P-HOB33", "PATH", "Hoboken–33 St", "#4d92fb", [1468831, 7943884], ["859"]],
  ["P-JSQ33", "PATH", "Journal Square–33 St", "#ff9900", [1468832, 7943925], ["861", "1024"]],
  ["P-HOBWTC", "PATH", "Hoboken–World Trade Center", "#65c100", [1468847, 7943872], ["860"]],
  ["NEC", "NJ Transit", "Northeast Corridor", "#ef3e42", [9795464, 9795465], ["NEC"]],
  ["NJCL", "NJ Transit", "North Jersey Coast", "#00a4e4", [207401], ["NJCL", "NJCLL"]],
  ["RVL", "NJ Transit", "Raritan Valley", "#faa634", [1122386], ["RARV"]],
  ["MOR", "NJ Transit", "Morristown", "#00a94f", [1377998], ["MNE"]],
  ["GLD", "NJ Transit", "Gladstone", "#a1d5ae", [1377996], ["MNEG"]],
  ["MOBO", "NJ Transit", "Montclair-Boonton", "#e66b5b", [1377999], ["BNTN", "BNTNM"]],
  ["MAIN", "NJ Transit", "Main", "#ffd006", [1377995], ["MNBN", "MNBNP"]],
  ["BERG", "NJ Transit", "Bergen County", "#c3c4c6", [1377997], ["MNBN", "MNBNP"]],
  ["PASC", "NJ Transit", "Pascack Valley", "#8e258d", [2641819], ["PASC"]],
  ["MEAD", "NJ Transit", "Meadowlands", "#9ea5ab", [2641818], ["MRL"]],
  ["HAR", "Metro-North", "Harlem", "#0039a6", [1158719], ["Harlem"]],
  ["HUD", "Metro-North", "Hudson", "#009b3a", [1186686], ["Hudson"]],
  ["NH", "Metro-North", "New Haven", "#ee0034", [1260624, 13422030, 13422031], ["New Haven"]],
  ["PJ", "LIRR", "Port Jefferson", "#006ec7", [1255264], ["Port Jefferson Branch"]],
  // The LIRR's lines are its timetables' branches (mta.info: LIRR timetables).
  // The Ronkonkoma Branch timetable runs on to Greenport, which the GTFS keeps as
  // a "Greenport Service" route of its own, on the Main Line's relation.
  ["RON", "LIRR", "Ronkonkoma", "#a626aa", [8325874, 21158270, 3898476], ["Ronkonkoma Branch", "Greenport Service"]],
  ["BAB", "LIRR", "Babylon", "#00985f", [4509484, 4509485], ["Babylon Branch"]],
  ["MTK", "LIRR", "Montauk", "#00b2a9", [14264133], ["Montauk Branch"]],
  ["PW", "LIRR", "Port Washington", "#c60c30", [1834644], ["Port Washington Branch"]],
  ["HEM", "LIRR", "Hempstead", "#ce8e00", [4600806, 14460239], ["Hempstead Branch"]],
  ["FR", "LIRR", "Far Rockaway", "#6e3219", [8712204, 8712205], ["Far Rockaway Branch"]],
  ["LB", "LIRR", "Long Beach", "#ff6319", [8712202, 8712203], ["Long Beach Branch"]],
  ["WH", "LIRR", "West Hempstead", "#00a1de", [3917588], ["West Hempstead Branch"]],
  ["OB", "LIRR", "Oyster Bay", "#00af3f", [1308975], ["Oyster Bay Branch"]],
  // The GTFS cuts every branch's trips at Jamaica: Penn Station, Grand Central
  // Madison, Atlantic Terminal and the stations between are this route alone.
  // It is no branch (every branch's timetable runs on to the city terminals):
  // the page uses it as the stretch west of Jamaica that the branches share,
  // and lists no line or ride for it (ZONE_LINES in subway.astro).
  // Its track is the infrastructure relations: Main Line, the Penn Station and
  // Grand Central branches, the Atlantic Branch and the Long Island City Branch.
  ["CTZ", "LIRR", "City Terminal Zone", "#4d5357", [3898476, 15961261, 15399801, 3917581, 15961260], ["City Terminal Zone"]],
  // The airport trains publish no GTFS: their stations are the stops their own
  // OSM relations list (OSM_STOPS below). AirTrain JFK's three routes in the
  // colors of its own map; AirTrain Newark is one shuttle, both ways.
  ["JAM", "AirTrain JFK", "Jamaica", "#ea432c", [7895554], []],
  ["HB", "AirTrain JFK", "Howard Beach", "#14af57", [7895590], []],
  ["TRM", "AirTrain JFK", "All Terminals", "#ffc200", [7895591], []],
  ["EWR", "AirTrain Newark", "AirTrain Newark", "#0072ce", [7638916, 7638917], []],
];

const CACHE = process.env.OSM_CACHE;

async function relation(id) {
  const file = CACHE && path.join(CACHE, `${id}.json`);

  if (file && fs.existsSync(file)) return JSON.parse(fs.readFileSync(file, "utf8"));

  for (let i = 0; ; i++) {
    const res = await fetch(`https://api.openstreetmap.org/api/0.6/relation/${id}/full.json`, { headers: { "User-Agent": "personal-site-subway-map/1.0" } });

    if (res.ok) {
      const json = await res.json();

      if (file) fs.writeFileSync(file, JSON.stringify(json));

      return json;
    }

    if (i === 3) throw new Error(`relation ${id}: HTTP ${res.status}`);
    await new Promise((r) => setTimeout(r, 2000 * 2 ** i));
  }
}

// local meters, as in generate-subway-geo.mjs
const X = (lon) => (lon + 74) * 84300, Y = (lat) => (lat - 40.7) * 111000;

const round = ([lon, lat]) => [+lon.toFixed(6), +lat.toFixed(6)];

const LON = (x) => x / 84300 - 74, LAT = (y) => y / 111000 + 40.7;

// ---- 0. GTFS: each railroad's stations, and which routes stop at them ----
function csv(text) {
  const rows = [];
  let row = [], cell = "", q = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (q) {
      if (ch === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") { row.push(cell); cell = ""; }
    else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell); rows.push(row); row = []; cell = "";
    } else cell += ch;
  }

  if (cell || row.length) { row.push(cell); rows.push(row); }

  const [head, ...body] = rows.filter((r) => r.length > 1);

  return body.map((r) => Object.fromEntries(head.map((h, i) => [h.replace(/^\uFEFF/, ""), r[i]])));
}

const feeds = {}; // railroad -> { stations: Map(id -> { id, name, p }), served: Map(route key -> Set(station id)) }

for (const [railroad, url] of Object.entries(FEEDS)) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "rr-gtfs-")), zip = path.join(dir, "feed.zip");

  fs.writeFileSync(zip, Buffer.from(await (await fetch(url)).arrayBuffer()));
  execFileSync("unzip", ["-o", "-q", zip, "stops.txt", "routes.txt", "trips.txt", "stop_times.txt", "-d", dir]);
  const read = (f) => csv(fs.readFileSync(path.join(dir, f), "utf8"));
  const stops = read("stops.txt"), parent = new Map(stops.map((t) => [t.stop_id, t.parent_station || t.stop_id]));
  const stations = new Map();

  for (const t of stops) {
    if (parent.get(t.stop_id) === t.stop_id) stations.set(t.stop_id, { id: t.stop_id, name: t.stop_name, p: [X(+t.stop_lon), Y(+t.stop_lat)] });
  }

  const keys = new Map(read("routes.txt").map((r) => [r.route_id, [r.route_id, r.route_short_name, r.route_long_name].filter(Boolean)]));
  const tripKeys = new Map(read("trips.txt").map((t) => [t.trip_id, keys.get(t.route_id) ?? []]));
  const served = new Map();

  for (const st of read("stop_times.txt")) {
    for (const k of tripKeys.get(st.trip_id) ?? []) {
      if (!served.has(k)) served.set(k, new Set());
      served.get(k).add(parent.get(st.stop_id));
    }
  }

  feeds[railroad] = { stations, served };
  fs.rmSync(dir, { recursive: true });
}

// The airport trains' stations: the stop nodes their route relations list, one
// station per name (each track has its own stop node), at their middle. Named
// stops only: AirTrain Newark's unnamed stop is its employees-only station.
const OSM_STOPS = ["AirTrain JFK", "AirTrain Newark"];

const STOP_NAME = { "AirTrain Rail Link": "Rail Link Station", "Terminals 5 6": "Terminals 5 & 6", "Parking 5 6 Zone B": "Parking Zone B" };

// the station's id is its name, lowercased and hyphenated: "jfk:terminal-1"
const slug = (name) => name.toLowerCase().replace(/&/g, "and").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");

// AirTrain JFK's routes run one way round the terminals (Jamaica, Federal Circle,
// Terminal 1, 4, 5 & 6, 8, Federal Circle, Jamaica): each relation lists its
// stops in running order, kept here per line as station ids.
const ONE_WAY = new Set(["JAM", "HB", "TRM"]);

const runs = new Map(); // line code -> its relations' stop ids, in order

for (const railroad of OSM_STOPS) {
  const at = new Map(), served = new Map(); // name -> [x, y][]; code -> names

  for (const [code, rr, , , ids] of LINES) {
    if (rr !== railroad) continue;
    served.set(code, new Set());

    for (const id of ids) {
      const run = [];
      const { elements } = await relation(id), node = new Map(elements.filter((e) => e.type === "node").map((e) => [e.id, e]));

      for (const m of elements.find((e) => e.type === "relation" && e.id === id).members) {
        const n = m.type === "node" && m.role.startsWith("stop") ? node.get(m.ref) : null, name = n ? (STOP_NAME[n.tags?.name] ?? n.tags?.name) : null;

        if (!name) continue;

        if (!at.has(name)) at.set(name, []);
        at.get(name).push([X(n.lon), Y(n.lat)]);
        served.get(code).add(name);
        run.push(slug(name));
      }

      runs.set(code, [...(runs.get(code) ?? []), run]);
    }
  }

  const mid = (ps) => [ps.reduce((t, q) => t + q[0], 0) / ps.length, ps.reduce((t, q) => t + q[1], 0) / ps.length];

  feeds[railroad] = {
    stations: new Map([...at].map(([name, ps]) => [slug(name), { id: slug(name), name, p: mid(ps) }])),
    served: new Map([...served].map(([code, names]) => [code, new Set([...names].map(slug))])),
  };
}

// Stops riders can't use: the LIRR's Hillside Facility is a yard stop, its
// timetable "employees only".
const CLOSED = new Set(["Hillside Facility"]);

// A line's stations: those its routes serve, or with no routes listed, every
// station of the railroad, kept later only if it sits on the line's rails.
function stationsServed(railroad, routes) {
  const { stations, served } = feeds[railroad];

  if (!routes.length) return [...stations.values()];
  const ids = new Set(routes.flatMap((r) => [...(served.get(r) ?? [])]));

  return [...stations.values()].filter((s) => ids.has(s.id) && !CLOSED.has(s.name));
}

// ---- 1. per line: its track as a graph, and its stations ----
// OSM's stop order can't be trusted (a "<=>" relation lists both ways round, and
// branches interleave), so segments come from the track itself: from each
// station, walk the line's rails outward and stop at the first station met on
// each path. Those are its neighbors, branches and all.
const nodeAt = new Map(); // node id -> [x, y]

const lines = [];

for (const [code, railroad, name, color, ids, gtfsRoutes] of LINES) {
  const adj = new Map(); // node -> Map(node -> m)

  const link = (a, b) => {
    const d = Math.hypot(nodeAt.get(a)[0] - nodeAt.get(b)[0], nodeAt.get(a)[1] - nodeAt.get(b)[1]);

    if (!adj.has(a)) adj.set(a, new Map());

    if (!adj.has(b)) adj.set(b, new Map());
    adj.get(a).set(b, d);
    adj.get(b).set(a, d);
  };

  for (const id of ids) {
    const { elements } = await relation(id);

    for (const e of elements) if (e.type === "node") nodeAt.set(e.id, [X(e.lon), Y(e.lat)]);
    const ways = new Map(elements.filter((e) => e.type === "way").map((e) => [e.id, e.nodes]));
    const rel = elements.find((e) => e.type === "relation" && e.id === id);

    for (const m of rel.members) {
      if (m.type === "way" && !m.role.startsWith("platform") && ways.has(m.ref)) {
        const w = ways.get(m.ref).filter((n) => nodeAt.has(n));

        for (let i = 1; i < w.length; i++) link(w[i - 1], w[i]);
      }
    }
  }

  lines.push({ code, railroad, name, color, adj, stops: stationsServed(railroad, OSM_STOPS.includes(railroad) ? [code] : gtfsRoutes) });

  if (process.env.DEBUG) console.error(code, "rail nodes", adj.size, "gtfs stations", lines.at(-1).stops.length);
}

// ---- 2. stations: GTFS's, one per station, id "<railroad>:<stop id>" ----
const stations = new Map(); // id -> { id, name, p }

const RR_KEY = { PATH: "p", "NJ Transit": "nj", "Metro-North": "mn", LIRR: "li", "AirTrain JFK": "jfk", "AirTrain Newark": "ewr" };

// Stations whose GTFS point sits further than 300 m from their own tracks: the
// LIRR's Penn Station (342 m) and Jamaica (336 m). Cut off, every branch stopped
// short of both, at Woodside or Kew Gardens.
const FAR = { "li:237": 400, "li:102": 400 };

// NJ Transit's feed names stations in capitals ("NEW YORK PENN STATION")
const SMALL = new Set(["of", "on", "at", "the", "and"]);

function tidy(name) {
  if (name === "MEADOWLANDS RAIL STATION") return "Meadowlands";

  // its two levels are one station (SAME_STATION)
  if (name.toUpperCase() === "SECAUCUS UPPER LEVEL") return "Secaucus Junction";

  if (name !== name.toUpperCase()) return name;

  return name.toLowerCase().replace(/[a-z][a-z'.]*/g, (w, i) => (i && SMALL.has(w) ? w : w[0].toUpperCase() + w.slice(1)));
}

const pathLen = (pts) => pts.reduce((s, p, i) => (i ? s + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);

// Hops along track no passenger train runs, which a line's relation takes in:
// Long Island City - Penn Station through Sunnyside Yard, and Jamaica -
// Hunterspoint Avenue on the freight-only lower Montauk. Hunterspoint trains
// run by Woodside, which lineRoute fills in.
const NO_SERVICE = new Set(["li:118|li:237", "li:102|li:90"]);

// ---- 3. segments: from each station, the track to the next station each way ----
const segs = [], problems = [];

for (const ln of lines) {
  const stOf = new Map(); // rail node -> station

  const anchor = new Map(); // station -> its nearest rail node, where its segments end

  // A station owns every rail node near it, on every track: snapped to one node
  // of one track, the walk passed it on the next track over and linked the
  // stations either side. Near = within 150 m of its nearest rail node (a
  // terminal's GTFS point is its concourse, up to 300 m from the platforms).
  const railNodes = [...ln.adj.keys()];

  for (const g of ln.stops) {
    const d = railNodes.map((m) => Math.hypot(nodeAt.get(m)[0] - g.p[0], nodeAt.get(m)[1] - g.p[1]));
    const nearest = Math.min(...d), id = RR_KEY[ln.railroad] + ":" + g.id;

    // on another branch of the same route (Glen Rock's two stations are 350 m apart)
    if (nearest > (FAR[id] ?? 300)) { if (process.env.DEBUG) console.error(ln.code, "skips", g.name, Math.round(nearest), "m off its rails"); continue; }

    if (!stations.has(id)) stations.set(id, { id, name: tidy(g.name), p: g.p });
    anchor.set(stations.get(id), railNodes[d.indexOf(nearest)]);

    railNodes.forEach((m, i) => {
      // the closer station wins a node two of them reach
      if (d[i] <= nearest + 150 && (!stOf.has(m) || stOf.get(m).dist > d[i])) stOf.set(m, { st: stations.get(id), dist: d[i] });
    });
  }

  for (const [m, v] of stOf) stOf.set(m, v.st);

  const found = new Map(); // "a|b" -> { len, pts }

  for (const st of new Set(stOf.values())) {
    const starts = [...stOf].flatMap(([n, s]) => (s === st ? [n] : []));
    const dist = new Map(starts.map((n) => [n, 0])), prev = new Map(), queue = [...starts], done = new Set();

    // Dijkstra (the graphs are a few thousand nodes; a linear scan is fine)
    while (queue.length) {
      let bi = 0;

      for (let i = 1; i < queue.length; i++) if (dist.get(queue[i]) < dist.get(queue[bi])) bi = i;
      const u = queue.splice(bi, 1)[0];

      if (done.has(u)) continue;
      done.add(u);
      const other = stOf.get(u);

      if (other && other !== st) {
        // reached the next station along this path: record it, go no further
        const pts = [];

        for (let v = u; v !== undefined; v = prev.get(v)) pts.push(nodeAt.get(v));
        pts.reverse();
        const k = [st.id, other.id].sort().join("|"), len = dist.get(u);

        if (!found.has(k) || found.get(k).len > len) found.set(k, { len, pts: st.id < other.id ? pts : pts.reverse(), a: st.id < other.id ? st : other, b: st.id < other.id ? other : st });
        continue;
      }

      for (const [v, d] of ln.adj.get(u) ?? []) {
        if (done.has(v)) continue;
        const nd = dist.get(u) + d;

        if (!dist.has(v) || nd < dist.get(v)) { dist.set(v, nd); prev.set(v, u); queue.push(v); }
      }
    }
  }

  // Shortest path from one station's anchor to the other's, through their own
  // zones and unclaimed track only. The neighbor walk above stopped where it first
  // touched a station's zone, up to 150 m short, and lines stopped short of
  // their terminals.
  function between(a, b) {
    const from = anchor.get(a), to = anchor.get(b), ok = (n) => !stOf.has(n) || stOf.get(n) === a || stOf.get(n) === b;
    const dist = new Map([[from, 0]]), prev = new Map(), queue = [from], done = new Set();

    while (queue.length) {
      let bi = 0;

      for (let i = 1; i < queue.length; i++) if (dist.get(queue[i]) < dist.get(queue[bi])) bi = i;
      const u = queue.splice(bi, 1)[0];

      if (done.has(u)) continue;

      if (u === to) break;
      done.add(u);

      for (const [v, d] of ln.adj.get(u) ?? []) {
        if (done.has(v) || !ok(v)) continue;
        const nd = dist.get(u) + d;

        if (!dist.has(v) || nd < dist.get(v)) { dist.set(v, nd); prev.set(v, u); queue.push(v); }
      }
    }

    if (!dist.has(to)) return null;
    const pts = [];

    for (let v = to; v !== undefined; v = prev.get(v)) pts.push(nodeAt.get(v));

    return { len: dist.get(to), pts: pts.reverse() };
  }

  const kept = [];

  for (const hop of found.values()) {
    if (NO_SERVICE.has([hop.a.id, hop.b.id].sort().join("|"))) continue;
    const { a, b } = hop, full = between(a, b), { len, pts } = full && full.len < hop.len + 400 ? full : hop;
    const direct = Math.hypot(pts.at(-1)[0] - pts[0][0], pts.at(-1)[1] - pts[0][1]);

    // a path round a wye or through a yard back to the line's own next station
    if (len > direct * 2.5 + 500) { problems.push(`${ln.code}: ${a.name} - ${b.name} only the long way round (${(len / 1000).toFixed(1)} km)`); continue; }

    kept.push({ a, b, len, pts });
  }

  // A hop that skips a station: a bypass track (the LIRR's round Jamaica) reached
  // the station past it without touching its zone, so Kew Gardens - East New York
  // sat beside Kew Gardens - Jamaica - East New York. Dropped when the way through
  // a station is within 15% of it.
  const lenOf = new Map(kept.map((h) => [[h.a.id, h.b.id].sort().join("|"), h.len]));

  const hopLen = (x, y) => lenOf.get([x.id, y.id].sort().join("|"));

  // longest first, each drop taken out before the next is weighed, so two hops
  // can't each be dropped through the other
  for (const h of kept.sort((x, y) => y.len - x.len)) {
    const via = [...stations.values()].find((c) => c !== h.a && c !== h.b && hopLen(h.a, c) && hopLen(c, h.b) && hopLen(h.a, c) + hopLen(c, h.b) < h.len * 1.15);

    if (via) {
      if (process.env.DEBUG) console.error(ln.code, "drops", h.a.name, "-", h.b.name, "(through", via.name + ")");
      lenOf.delete([h.a.id, h.b.id].sort().join("|"));
      continue;
    }

    segs.push({ sg: { id: `${ln.code}|${h.a.id}|${h.b.id}`, svc: ln.code, a: h.a.id, b: h.b.id }, pts: simplify(h.pts, 1) });
  }
}

// Douglas–Peucker in meters
function simplify(pts, tol) {
  if (pts.length < 3) return pts;
  const [ax, ay] = pts[0], [bx, by] = pts.at(-1), L = Math.hypot(bx - ax, by - ay) || 1;
  let far = 0, at = 0;

  for (let i = 1; i < pts.length - 1; i++) {
    const d = Math.abs((bx - ax) * (ay - pts[i][1]) - (ax - pts[i][0]) * (by - ay)) / L;

    if (d > far) { far = d; at = i; }
  }

  return far <= tol ? [pts[0], pts.at(-1)] : [...simplify(pts.slice(0, at + 1), tol).slice(0, -1), ...simplify(pts.slice(at), tol)];
}

// ---- 3b. ferries: no rails, so each route's GTFS shapes between its stops ----
// NYC Ferry and the Staten Island Ferry, logged like the railroads: a segment is
// one route's water between two landings it calls at in a row. Its course is the
// trip's GTFS shape, cut at the points nearest each landing (or a straight line where
// a trip has no shape). Route type 4 only: the Rockaway shuttles are buses.
const FERRIES = {
  "NYC Ferry": { key: "fy", url: "https://files.mobilitydatabase.org/mdb-515/latest.zip" },
  "Staten Island Ferry": { key: "sif", url: "https://files.mobilitydatabase.org/mdb-518/latest.zip" },
};

const ferryCodes = [];

for (const [railroad, { key, url }] of Object.entries(FERRIES)) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ferry-gtfs-")), zip = path.join(dir, "feed.zip");

  fs.writeFileSync(zip, Buffer.from(await (await fetch(url)).arrayBuffer()));
  // -j: the Staten Island Ferry's zip keeps its files in a folder
  execFileSync("unzip", ["-o", "-q", "-j", zip, "*stops.txt", "*routes.txt", "*trips.txt", "*stop_times.txt", "*shapes.txt", "-d", dir]);
  const read = (f) => csv(fs.readFileSync(path.join(dir, f), "utf8"));
  const stops = new Map(read("stops.txt").map((t) => [t.stop_id, t]));
  const courses = new Map();

  for (const pt of read("shapes.txt").sort((a, b) => a.shape_pt_sequence - b.shape_pt_sequence)) {
    if (!courses.has(pt.shape_id)) courses.set(pt.shape_id, []);
    courses.get(pt.shape_id).push([X(+pt.shape_pt_lon), Y(+pt.shape_pt_lat)]);
  }

  const calls = new Map(); // trip -> [stop ids in order]

  for (const st of read("stop_times.txt").sort((a, b) => a.stop_sequence - b.stop_sequence)) {
    if (!calls.has(st.trip_id)) calls.set(st.trip_id, []);
    calls.get(st.trip_id).push(st.stop_id);
  }

  const trips = read("trips.txt");

  for (const r of read("routes.txt").filter((r) => r.route_type === "4")) {
    const code = key.toUpperCase() + "-" + r.route_id, hops = new Map(); // "a|b" -> { a, b, pts, len }

    ferryCodes.push(code);
    lines.push({ code, railroad, name: tidy(r.route_long_name || r.route_short_name), color: "#" + (r.route_color || "4d92fb").toLowerCase() });

    for (const t of trips.filter((t) => t.route_id === r.route_id)) {
      const ids = calls.get(t.trip_id) ?? [], course = courses.get(t.shape_id);

      // each landing's nearest shape point, never behind the previous landing's
      let from = 0;

      for (let i = 0; i < ids.length; i++) {
        const g = stops.get(ids[i]), here = [X(+g.stop_lon), Y(+g.stop_lat)];
        let at = from;

        if (course) for (let j = from; j < course.length; j++) if (Math.hypot(course[j][0] - here[0], course[j][1] - here[1]) < Math.hypot(course[at][0] - here[0], course[at][1] - here[1])) at = j;

        if (i) {
          const prev = stops.get(ids[i - 1]), there = [X(+prev.stop_lon), Y(+prev.stop_lat)];
          const pts = [there, ...(course ? course.slice(from, at + 1) : []), here];
          const a = key + ":" + prev.stop_id, b = key + ":" + g.stop_id, len = pathLen(pts);

          for (const [id, s] of [[a, prev], [b, g]]) if (!stations.has(id)) stations.set(id, { id, name: tidy(s.stop_name), p: [X(+s.stop_lon), Y(+s.stop_lat)] });
          const k = [a, b].sort().join("|");

          if (a !== b && (!hops.has(k) || hops.get(k).len > len)) hops.set(k, { a: a < b ? a : b, b: a < b ? b : a, pts: a < b ? pts : pts.reverse(), len });
        }

        from = at;
      }
    }

    // Some trips skip a landing (the East River route's expresses pass South
    // Williamsburg), which leaves a hop beside the two it skips over. A ferry's
    // course is too rough to compare lengths, so any hop that two others join
    // up around goes, longest first.
    const has = (x, y) => hops.has([x, y].sort().join("|"));

    for (const [k, h] of [...hops].sort((x, y) => y[1].len - x[1].len)) {
      if ([...stations.keys()].some((c) => c !== h.a && c !== h.b && has(h.a, c) && has(c, h.b))) { hops.delete(k); continue; }

      segs.push({ sg: { id: `${code}|${h.a}|${h.b}`, svc: code, a: h.a, b: h.b }, pts: simplify(h.pts, 1) });
    }
  }

  fs.rmSync(dir, { recursive: true });
}

// ---- 4. side-by-side slots where lines share track, as the subway's ----
// NJ Transit, Metro-North and the LIRR are drawn one color each, a railroad as
// one network: its lines' shared trunk (the LIRR's six branches from Penn
// Station to Jamaica) is one line on the map, not a fan of six. So these
// railroads are bundled as one service each, and a stretch two of their lines
// both run between the same two stations is bundled once and drawn on the same
// track for both. The segments stay per line: the saved log keeps its ids, and
// the page lights the shared stretch if any line's segment on it is ridden.
// PATH and the ferries keep a color and a slot per line.
const ONE_COLOR = { "NJ Transit": "#f58025", "Metro-North": "#4f86d9", LIRR: "#9a7fd1" };

const railroadOf = Object.fromEntries(lines.map((l) => [l.code, l.railroad]));

const trunkOf = (sg) => (ONE_COLOR[railroadOf[sg.svc]] ? railroadOf[sg.svc] + "|" + sg.a + "|" + sg.b : sg.id);

const drawn = new Map(); // trunk key -> the one segment bundled for it

for (const s of segs) if (!drawn.has(trunkOf(s.sg))) drawn.set(trunkOf(s.sg), { sg: { ...s.sg, id: trunkOf(s.sg), svc: ONE_COLOR[railroadOf[s.sg.svc]] ? railroadOf[s.sg.svc] : s.sg.svc }, pts: s.pts });

// Where a one-color railroad's lines run side by side between different
// stations they are drawn on different OSM ways, metres to tens of metres apart:
// at Jamaica the main line, the Montauk branch and the Atlantic branch came in as
// a braid of near-parallel purple strands crossing each other. The bundler only
// pulls different services together, and a railroad is one service here, so its
// own strands are laid onto one another first: the stretch most lines share is
// placed first, and each later one's track within SNAP_SAME m of an earlier
// one's, running the same way, moves onto it (fully within SNAP_SAME m, letting
// go by SNAP_FREE m, so a branch peels off smoothly). Stations stay where they are.
const SNAP_SAME = 45;

const SNAP_FREE = 90;

const SNAP_SMOOTH = 6; // the pull is averaged over this many steps either side

const SNAP_STEP = 10; // track is cut into steps this long first, so a pull bends it rather than kinks it

const SNAP_CELL = 100;

{
  const members = new Map();

  for (const s of segs) members.set(trunkOf(s.sg), (members.get(trunkOf(s.sg)) ?? 0) + 1);
  const placed = new Map(); // railroad -> grid of placed track edges

  const cellKey = (x, y) => Math.floor(x / SNAP_CELL) + "," + Math.floor(y / SNAP_CELL);

  for (const [k, t] of [...drawn.entries()].sort((x, y) => members.get(y[0]) - members.get(x[0]))) {
    const railroad = railroadOf[segs.find((s) => trunkOf(s.sg) === k).sg.svc];

    if (!ONE_COLOR[railroad]) continue;

    if (!placed.has(railroad)) placed.set(railroad, new Map());
    const grid = placed.get(railroad), pts = [t.pts[0]];

    for (let i = 1; i < t.pts.length; i++) {
      const [a, b] = [t.pts[i - 1], t.pts[i]], n = Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / SNAP_STEP);

      for (let j = 1; j <= n; j++) pts.push([a[0] + ((b[0] - a[0]) * j) / n, a[1] + ((b[1] - a[1]) * j) / n]);
    }

    const shift = pts.map((p, i) => {
      if (i === 0 || i === pts.length - 1) return [0, 0];
      const a = pts[i - 1], b = pts[i + 1], n = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1, dir = [(b[0] - a[0]) / n, (b[1] - a[1]) / n];
      let best = null;

      for (let dx = -1; dx <= 1; dx++) {
        for (let dy = -1; dy <= 1; dy++) {
          for (const [e0, e1] of grid.get(cellKey(p[0] + dx * SNAP_CELL, p[1] + dy * SNAP_CELL)) ?? []) {
            const ex = e1[0] - e0[0], ey = e1[1] - e0[1], len = Math.hypot(ex, ey) || 1;

            if (Math.abs((ex * dir[0] + ey * dir[1]) / len) < 0.8) continue;
            const f = Math.max(0, Math.min(1, ((p[0] - e0[0]) * ex + (p[1] - e0[1]) * ey) / (len * len)));
            const q = [e0[0] + f * ex, e0[1] + f * ey], d = Math.hypot(q[0] - p[0], q[1] - p[1]);

            if (d <= SNAP_FREE && (!best || d < best.d)) best = { q, d };
          }
        }
      }

      if (!best) return [0, 0];
      const k = Math.min(1, (SNAP_FREE - best.d) / (SNAP_FREE - SNAP_SAME));

      return [k * (best.q[0] - p[0]), k * (best.q[1] - p[1])];
    });

    // the pull averaged over SNAP_SMOOTH steps either side, so it slides on and off
    // instead of jumping where the nearest placed track switches
    t.pts = simplify(
      pts.map((p, i) => {
        if (i === 0 || i === pts.length - 1) return p;
        let x = 0, y = 0, n = 0;

        for (let j = Math.max(0, i - SNAP_SMOOTH); j <= Math.min(pts.length - 1, i + SNAP_SMOOTH); j++) { x += shift[j][0]; y += shift[j][1]; n++; }

        return [p[0] + x / n, p[1] + y / n];
      }),
      1,
    );

    for (let i = 0; i < t.pts.length - 1; i++) {
      const e = [t.pts[i], t.pts[i + 1]];

      for (let x = Math.floor(Math.min(e[0][0], e[1][0]) / SNAP_CELL); x <= Math.floor(Math.max(e[0][0], e[1][0]) / SNAP_CELL); x++) {
        for (let y = Math.floor(Math.min(e[0][1], e[1][1]) / SNAP_CELL); y <= Math.floor(Math.max(e[0][1], e[1][1]) / SNAP_CELL); y++) {
          if (!grid.has(x + "," + y)) grid.set(x + "," + y, []);
          grid.get(x + "," + y).push(e);
        }
      }
    }
  }
}

const order = [...new Set([...LINES.map(([code, railroad]) => (ONE_COLOR[railroad] ? railroad : code)), ...ferryCodes])];

const trunkSections = sectionLines([...drawn.values()], order, { sameTrack: 40, merge: 45 });

const sections = Object.fromEntries(segs.map(({ sg }) => [sg.id, trunkSections[trunkOf(sg)]]));

// PATH runs under 6 Av from 33 St to 9 St, the same street as the subway's
// B/D/F/M, which this bundler never sees: both were drawn on one centerline,
// PATH over the orange. PATH's stretch there moves STEP_ASIDE slots to the west
// of it, out from under the subway's line.
const ASIDE = new Set(["p:26724", "p:26723", "p:26722", "p:26725"]); // 33 St, 23 St, 14 St, 9 St

const STEP_ASIDE = 1.6;

for (const { sg } of segs) {
  if (!ASIDE.has(sg.a) || !ASIDE.has(sg.b)) continue;

  for (const pc of sections[sg.id]) {
    // the slot's sign is the right of the piece's own direction; west is right going north
    const dy = pc.pts.at(-1)[1] - pc.pts[0][1], dx = pc.pts.at(-1)[0] - pc.pts[0][0];
    pc.o += (dy - dx > 0 ? -1 : 1) * STEP_ASIDE;
  }
}

const toLonLat = ([x, y]) => round([LON(x), LAT(y)]);

const MI = 1609.344;

// One building, two railroads' stations: each railroad's GTFS has its own stop
// for it, and the second is folded into the first. Segment ids keep the
// railroad's own stop (the saved log is keyed by them); only their ends move,
// so a ride on either railroad starts and ends at the one marker. The marker
// sits halfway between the two GTFS points. subway-marks.ts moves a visit
// logged at a folded stop onto the one it went into.
const SAME_STATION = {
  "nj:105": "li:237", // NJ Transit's New York Penn Station -> the LIRR's Penn Station
  "li:349": "mn:1", // the LIRR's Grand Central (Madison, under the terminal) -> Metro-North's Grand Central
  // the airport trains' platforms at the railroads' stations, a bridge apart
  "jfk:jamaica": "li:102", // AirTrain JFK's Jamaica -> the LIRR's Jamaica
  "ewr:rail-link-station": "nj:37953", // AirTrain Newark's Rail Link Station -> NJ Transit's Newark Airport
  // and one station's two levels, which NJ Transit's feed keeps apart
  "nj:38174": "nj:38187", // Secaucus Lower Level (Main, Bergen County, Pascack Valley, Meadowlands) -> Upper Level
};

const canon = (id) => SAME_STATION[id] ?? id;

for (const [from, to] of Object.entries(SAME_STATION)) {
  const a = stations.get(from), b = stations.get(to);

  b.p = [(a.p[0] + b.p[0]) / 2, (a.p[1] + b.p[1]) / 2];
  stations.delete(from);
}

// A one-way line's segment runs the way its stops follow each other: d 1 for a
// to b only, -1 for b to a only. Track it runs both ways (Jamaica to Federal
// Circle) gets none.
function way(sg) {
  if (!ONE_WAY.has(sg.svc)) return {};
  const key = RR_KEY[railroadOf[sg.svc]] + ":";
  let fwd = false, back = false;

  for (const run of runs.get(sg.svc)) {
    for (let i = 1; i < run.length; i++) {
      const u = key + run[i - 1], v = key + run[i];

      if (u === sg.a && v === sg.b) fwd = true;

      if (u === sg.b && v === sg.a) back = true;
    }
  }

  if (fwd === back) return {};

  return { d: fwd ? 1 : -1 };
}

const out = {
  lines: lines.map(({ code, railroad, name, color }) => {
    const line = { id: code, railroad, name, color: ONE_COLOR[railroad] ?? color };

    if (FERRIES[railroad]) line.ferry = true;

    return line;
  }),
  stations: [...stations.values()].map((s) => ({ id: s.id, name: s.name, c: toLonLat(s.p) })),
  segs: segs.map(({ sg, pts }) => ({ id: sg.id, l: sg.svc, a: canon(sg.a), b: canon(sg.b), ...way(sg), mi: +(pathLen(pts) / MI).toFixed(3), p: sections[sg.id].map((pc) => ({ o: pc.o, c: pc.pts.map(toLonLat) })) })),
};

fs.writeFileSync(
  OUT,
  "// AUTO-GENERATED by scripts/generate-regional-rail.mjs from OpenStreetMap route relations\n" +
    "// (© OpenStreetMap contributors, ODbL). LINES: PATH, NJ Transit, Metro-North, LIRR, AirTrain and ferry lines.\n" +
    "// STATIONS: one per station. SEGS: station-to-station track per line, `mi` its length,\n" +
    "// `d` on a one-way line's (1: a to b only, -1: b to a only),\n" +
    "// `p` its pieces, each `c` ([lon, lat][]) with `o`, its slot among the lines sharing it.\n" +
    "\n" +
    "export const RR_LINES = " + JSON.stringify(out.lines) + ";\n" +
    "\n" +
    "export const RR_STATIONS = " + JSON.stringify(out.stations) + ";\n" +
    "\n" +
    "export const RR_SEGS = " + JSON.stringify(out.segs) + ";\n",
);

for (const ln of out.lines) {
  const mine = out.segs.filter((s) => s.l === ln.id);

  console.log(`${ln.railroad} ${ln.name}: ${mine.length} segments, ${mine.reduce((t, s) => t + s.mi, 0).toFixed(1)} mi`);
}

console.log(`${out.stations.length} stations -> ${OUT}`);

console.log(`\n${problems.length} problems:\n` + problems.join("\n"));
