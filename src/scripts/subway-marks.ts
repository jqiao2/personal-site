// Where /subway's marks live. The owner's log is saved to the site
// (/api/subway/log, table subway_marks); a visitor starts blank on every visit
// and their clicks last only as long as the page.
//
// The page is static, so it tells the owner apart by the readable `owner=1`
// hint cookie (see SiteHeader.astro). That only decides whether to ask: the API
// checks the real session, so a stranger with the hint gets a 401, not a log.

/** Marked stations / segments, as id → 1 sets. */
export type Marks = { st: Record<string, 1>; seg: Record<string, 1> };

const API = '/api/subway/log';

// The log used to live in localStorage under this key. The owner's first visit
// after the move uploads it if the site has nothing yet, then drops it.
const OLD_KEY = 'mta-subway-log-v2';

// Segment ids the data no longer has -> the segment that now covers that ride.
// The M's phantom B'way-Lafayette -> Marcy Av link is Essex St -> Marcy Av; the R's
// phantom Canal St -> DeKalb Av is Jay St-MetroTech -> DeKalb Av; the B's DeKalb Av ->
// 7 Av (Park Slope) is Atlantic Av -> 7 Av; the R's DeKalb Av -> Union St is DeKalb Av ->
// Atlantic Av; the A's 104 St -> Aqueduct Racetrack is Rockaway Blvd -> 104 St.
// The LIRR's Greenport stretch is the Ronkonkoma Branch's, as in its timetable,
// and Hillside Facility (employees only) is no station: Jamaica -> Hollis.
const RETIRED = {
	'M|92633|93927': 'M|92633|92642',
	'R|91885|92660': 'R|91876|91885',
	'B|91885|92036': 'B|91894|92036',
	'R|91885|91901': 'R|91885|91894',
	'A|93552|93589': 'A|93543|93552',
	'GPT|li:129|li:179': 'RON|li:129|li:179',
	'GPT|li:129|li:223': 'RON|li:129|li:223',
	'GPT|li:176|li:223': 'RON|li:176|li:223',
	'GPT|li:126|li:176': 'RON|li:126|li:176',
	'GPT|li:126|li:190': 'RON|li:126|li:190',
	'GPT|li:190|li:73': 'RON|li:190|li:73',
	'HEM|li:102|li:86': 'HEM|li:102|li:89',
	'HEM|li:86|li:89': 'HEM|li:102|li:89',
} satisfies Record<string, string>;

// Station ids the data folded into another: the same station in two railroads'
// feeds (generate-regional-rail.mjs, SAME_STATION). NJ Transit's New York Penn
// Station is the LIRR's Penn Station; the LIRR's Grand Central (Madison) is
// Metro-North's Grand Central. Secaucus's lower level is the one Secaucus
// Junction with its upper.
const RETIRED_ST = { 'nj:105': 'li:237', 'li:349': 'mn:1', 'nj:38174': 'nj:38187' } satisfies Record<string, string>;

export const isOwner = () => document.cookie.split('; ').includes('owner=1');

const toSets = (st: string[], seg: string[]): Marks => ({
	st: Object.fromEntries(st.map((id) => [id, 1 as const])),
	seg: Object.fromEntries(seg.map((id) => [id, 1 as const])),
});

type Payload = { kind: 'station' | 'segment'; ref: string; on: boolean } | { kind: 'station' | 'segment'; refs: string[]; on: boolean } | { st: string[]; seg: string[] };

async function send(method: 'GET' | 'POST' | 'PUT', body?: Payload) {
	const res = await fetch(API, {
		method,
		headers: body ? { 'content-type': 'application/json' } : {},
		body: body ? JSON.stringify(body) : undefined,
	});

	if (!res.ok) throw new Error(`${method} ${API}: ${res.status}`);

	return res;
}

export async function loadMarks(): Promise<Marks> {
	if (!isOwner()) return { st: {}, seg: {} };
	const saved: { st: string[]; seg: string[] } = await (await send('GET')).json();
	let old: Marks | null = null;

	try {
		old = JSON.parse(localStorage.getItem(OLD_KEY) ?? 'null');
	} catch {}

	if (old?.st && old.seg && !saved.st.length && !saved.seg.length) {
		const upload = { st: Object.keys(old.st), seg: Object.keys(old.seg) };
		await send('PUT', upload);
		saved.st = upload.st;
		saved.seg = upload.seg;
	}

	try {
		localStorage.removeItem(OLD_KEY);
	} catch {}

	// a segment the generator dropped keeps its ride on the one that replaced it
	for (const [old, now] of Object.entries(RETIRED)) {
		if (!saved.seg.includes(old)) continue;
		await send('POST', { kind: 'segment', ref: now, on: true });
		await send('POST', { kind: 'segment', ref: old, on: false });
		saved.seg = [...saved.seg.filter((id) => id !== old && id !== now), now];
	}

	// a visit to a folded station is a visit to the one it went into
	for (const [old, now] of Object.entries(RETIRED_ST)) {
		if (!saved.st.includes(old)) continue;
		await send('POST', { kind: 'station', ref: now, on: true });
		await send('POST', { kind: 'station', ref: old, on: false });
		saved.st = [...saved.st.filter((id) => id !== old && id !== now), now];
	}

	return toSets(saved.st, saved.seg);
}

/** Save one mark (owner only; a visitor's clicks aren't kept). */
export async function saveMark(kind: 'station' | 'segment', ref: string, on: boolean) {
	if (isOwner()) await send('POST', { kind, ref, on });
}

/** Save many marks of one kind in one request: a whole ride (owner only). */
export async function saveMarks(kind: 'station' | 'segment', refs: string[], on: boolean) {
	if (isOwner() && refs.length) await send('POST', { kind, refs, on });
}

/** Replace the whole saved log, after an import (owner only). */
export async function saveAll(marks: Marks) {
	if (isOwner()) await send('PUT', { st: Object.keys(marks.st), seg: Object.keys(marks.seg) });
}
