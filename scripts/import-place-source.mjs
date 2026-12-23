// Fill the gazetteer: every place a storable source knows about, kept locally.
//
// See supabase/migrations/0032_place_sources.sql for what the table is for and
// why these sources and not the richer ones. In short: the composer should be
// able to find a restaurant without asking the internet at the moment you are
// typing, and without a source that has to be re-fetched to stay licensed.
//
// Usage:
//   node --env-file=.env scripts/import-place-source.mjs dohmh --commit
//   node --env-file=.env scripts/import-place-source.mjs nys --commit
//   node --env-file=.env scripts/import-place-source.mjs overture --bbox nyc --commit
//   node --env-file=.env scripts/import-place-source.mjs overture --near "Lisbon, Portugal" --commit
//   node --env-file=.env scripts/import-place-source.mjs osm --near "Cape May, NJ" --commit
//   node --env-file=.env scripts/import-place-source.mjs foursquare --bbox nyc --commit
//
// Overture and OSM go through src/lib, the same readers the site's "load places
// near me" uses, so run this with the ts-hook (the npm scripts do):
//   npm run places:import -- overture --near "Mexico City" --commit
//   npm run places:refresh            (every source and city already imported)
//
// --near geocodes a place name to its bounding box with Nominatim: a town gives
// the town, a city the city. Give --bbox w,s,e,n when that is too big or small.
//
// --prune, with --commit, deletes this source's rows in the box that this run
// did not see: places that closed or left the source since the last import.
//
// Dry run by default: it fetches, reports what it would write, and stops.
//
// THE THREE SOURCES ARE NOT THE SAME SHAPE and the differences are the whole
// job of this file:
//
//   dohmh       A JSON API, one row per INSPECTION, so a restaurant open ten
//               years is in it fifty times. Folded by CAMIS, newest first.
//               ~27k establishments, ~30 MB of JSON, a couple of minutes.
//
//   overture    Parquet on S3: 16 files of about a gigabyte each, ~50M places.
//               Far too much to download, so it is queried in place with DuckDB
//               over HTTPS — only the row groups whose bounding box overlaps the
//               one asked for are ever fetched. Counting every place in the NYC
//               box across all sixteen takes about fifteen seconds that way.
//               The `s3://` path is deliberately not used: it demands AWS
//               credentials the anonymous bucket does not want, and a proxy may
//               inject the wrong ones. The public HTTPS endpoint needs none.
//
//   foursquare  Parquet too, published on HuggingFace rather than the S3 bucket
//               their docs point at — that bucket refuses anonymous listing.
//               Its category taxonomy is the best of the three, which is why it
//               is worth having even where Overture already answered.
//
// Every source lands in the same seven fields, and every row keeps the id its
// source gave it, so a re-import updates in place rather than duplicating.
import { createClient } from '@supabase/supabase-js';

const [, , sourceName, ...flags] = process.argv;

const commit = flags.includes('--commit');

const limit = Number(flagValue('--limit') ?? 0) || null;

const bboxName = flagValue('--bbox') ?? 'nyc';

const nearName = flagValue('--near');

const prune = flags.includes('--prune');

function flagValue(name) {
	const i = flags.indexOf(name);

	return i >= 0 ? flags[i + 1] : undefined;
}

/** Boxes worth naming. Everything else can be given as w,s,e,n. */
const BOXES = {
	// The five boroughs with a margin, which also catches the near edge of
	// Yonkers and Jersey City — where a few places on the list actually are.
	nyc: [-74.30, 40.47, -73.68, 40.94],
	// Cities lived in, imported so a backfill from another app finds its places
	// here rather than adding them by hand. Metro-wide, not just the core:
	// La Jolla to Chula Vista; Seattle across the water to the Eastside.
	'san-diego': [-117.32, 32.53, -116.85, 33.12],
	seattle: [-122.47, 47.40, -122.10, 47.78],
};

/** Set once, by `resolveBox`, before any source reads it. */
let resolved = null;

function box() {
	if (!resolved) throw new Error('box read before it was resolved');

	return resolved;
}

/** A place name → its bounding box, from Nominatim. */
async function geocodeBox(q) {
	const res = await fetch(`https://nominatim.openstreetmap.org/search?format=json&limit=1&q=${encodeURIComponent(q)}`, {
		headers: { 'user-agent': 'jasonqiao.com restaurant log (https://jasonqiao.com)' },
	});

	if (!res.ok) throw new Error(`Nominatim answered ${res.status}`);
	const [hit] = await res.json();

	if (!hit) throw new Error(`Nominatim does not know "${q}"`);
	// Nominatim's order is south, north, west, east.
	const [s, n, w, e] = hit.boundingbox.map(Number);
	process.stderr.write(`  ${hit.display_name}\n  box ${[w, s, e, n].map((v) => v.toFixed(3)).join(',')}\n`);

	return [w, s, e, n];
}

async function resolveBox() {
	resolved = nearName ? await geocodeBox(nearName) : namedBox(bboxName);
}

function namedBox(name) {
	if (BOXES[name]) return BOXES[name];
	const parts = name.split(',').map(Number);

	if (parts.length === 4 && parts.every(Number.isFinite)) return parts;
	throw new Error(`unknown --bbox "${name}" — use a name (${Object.keys(BOXES).join(', ')}) or w,s,e,n`);
}

/**
 * `fetch` that rides out a flaky connection.
 *
 * The Overture bucket is read over a long run of large requests, and a single
 * connect timeout among them used to throw the whole import away — the earlier
 * files already read, gone. S3 is reachable; it just refuses a connection now
 * and then. So each fetch is retried a few times with a growing pause before
 * the failure is allowed to propagate.
 */
async function fetchRetry(url, opts, tries = 5) {
	for (let i = 0; ; i++) {
		try {
			return await fetch(url, opts);
		} catch (err) {
			if (i >= tries - 1) throw err;
			process.stderr.write(`  retry ${i + 1}/${tries - 1} after ${String(err.cause?.code ?? err.message)}\n`);
			await new Promise((r) => setTimeout(r, 1000 * 2 ** i));
		}
	}
}

// ---------------------------------------------------------------------------
// Shared shaping
// ---------------------------------------------------------------------------

/** The name as the index stores it. Must match the API's normalizer exactly. */
export function normalize(raw) {
	return raw
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toUpperCase()
		.replace(/[^A-Z0-9 ]+/g, ' ')
		.split(/\s+/)
		.filter(Boolean)
		.join(' ');
}

/** "PIZZA HUT" → "Pizza hut"; drops the source's non-answers. */
function tidy(raw) {
	const v = (raw ?? '').trim().toLowerCase();

	if (!v || v === 'not listed/not applicable' || v === 'other' || v === 'unspecified') return null;

	return v[0].toUpperCase() + v.slice(1);
}

// ---------------------------------------------------------------------------
// DOHMH — NYC food-service establishments
// ---------------------------------------------------------------------------

const SOCRATA = 'https://data.cityofnewyork.us/resource/43nn-pn8j.json';

const PAGE = 50000;

async function fromDohmh() {
	const byCamis = new Map();

	for (let offset = 0; ; offset += PAGE) {
		const url =
			`${SOCRATA}?$select=camis,dba,boro,building,street,zipcode,cuisine_description,latitude,longitude,phone,inspection_date` +
			`&$where=latitude is not null and latitude != 0&$order=camis&$limit=${PAGE}&$offset=${offset}`;

		process.stderr.write(`  fetching rows ${offset}…\n`);
		const res = await fetch(url, { headers: { accept: 'application/json' } });

		if (!res.ok) throw new Error(`NYC Open Data answered ${res.status}`);
		const page = await res.json();

		for (const r of page) {
			const lat = Number(r.latitude);
			const lng = Number(r.longitude);

			// (0, 0) is the dataset saying it could not geocode this one.
			if (!Number.isFinite(lat) || !Number.isFinite(lng) || (lat === 0 && lng === 0)) continue;
			const prev = byCamis.get(r.camis);

			if (prev && prev.on >= (r.inspection_date ?? '')) continue;
			const cuisine = tidy(r.cuisine_description);
			byCamis.set(r.camis, {
				source: 'dohmh',
				source_id: r.camis,
				name: (r.dba ?? '').trim(),
				name_norm: normalize(r.dba ?? ''),
				lat,
				lng,
				address: [r.building, r.street].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim() || null,
				// Manhattan is left off, as it is everywhere else here: a place
				// there is "SoHo, New York", not "Manhattan, New York".
				locality: r.boro && r.boro !== 'Manhattan' ? r.boro : null,
				city: 'New York',
				region: 'New York',
				country: 'US',
				cuisines: cuisine ? [cuisine] : [],
				phone: (r.phone ?? '').trim() || null,
				website: null,
				on: r.inspection_date ?? '',
			});
		}

		if (page.length < PAGE) break;
	}

	return byCamis.values().filter((r) => r.name && r.name_norm).map(({ on: _on, ...row }) => row).toArray();
}

// ---------------------------------------------------------------------------
// NYS — Agriculture & Markets licensed retail food stores
// ---------------------------------------------------------------------------

const NYS = 'https://data.ny.gov/resource/9a8c-vfzj.json';

/** The five boroughs as the state names their counties. */
const BOROUGHS = { 'NEW YORK': null, KINGS: 'Brooklyn', QUEENS: 'Queens', BRONX: 'Bronx', RICHMOND: 'Staten Island' };

/**
 * The counters DOHMH never sees.
 *
 * A bagel shop or a deli counter inside a grocery is often licensed by the
 * state as a retail food store, not permitted by the city as a restaurant —
 * so it is on this list and not on the health department's. Only licenses
 * with food preparation (type C) or a bakery (B) are kept; a bare "A" is a
 * shop with nothing to eat on the spot. One row per license, already current.
 */
async function fromNys() {
	const counties = Object.keys(BOROUGHS).map((c) => `'${c}'`).join(',');

	const url =
		`${NYS}?$select=license_number,county,estab_type,entity_name,dba_name,street_number,street_name,georeference` +
		`&$where=county in(${counties}) and (estab_type like '%25B%25' or estab_type like '%25C%25') and georeference is not null` +
		`&$limit=50000`;

	process.stderr.write('  fetching state licenses…\n');
	const res = await fetchRetry(url, { headers: { accept: 'application/json' } });

	if (!res.ok) throw new Error(`data.ny.gov answered ${res.status}`);

	return (await res.json())
		.map((r) => {
			const [lng, lat] = r.georeference?.coordinates ?? [];
			// The trading name when there is one; the company name when not.
			const name = (r.dba_name || r.entity_name || '').trim();

			return {
				source: 'nys',
				source_id: r.license_number,
				name,
				name_norm: normalize(name),
				lat: Number(lat),
				lng: Number(lng),
				// Street names carry stray filler ("CROPSEY AVE ###").
				address: [r.street_number, r.street_name].filter(Boolean).join(' ').replace(/#+/g, '').replace(/\s+/g, ' ').trim() || null,
				locality: BOROUGHS[r.county] ?? null,
				city: 'New York',
				region: 'New York',
				country: 'US',
				cuisines: [],
				phone: null,
				website: null,
			};
		})
		.filter((r) => r.name_norm && Number.isFinite(r.lat) && Number.isFinite(r.lng) && r.lat !== 0);
}

// ---------------------------------------------------------------------------
// Overture and Foursquare — parquet, queried where it lies
// ---------------------------------------------------------------------------

/**
 * Overture, read off the public bucket by src/lib/overture.ts: only the row
 * groups whose bbox statistics overlap the box are fetched. Pure JavaScript
 * (hyparquet), so it needs no DuckDB, unlike Foursquare below.
 */
async function fromOverture() {
	const { overtureInBox } = await import('../src/lib/overture.ts');

	return overtureInBox(box(), (done, total) => process.stderr.write(`  row groups ${done}/${total}\r`));
}

/** OpenStreetMap via Overpass, by src/lib/osm-places.ts. Keep boxes town-sized. */
async function fromOsm() {
	const { osmInBox } = await import('../src/lib/osm-places.ts');

	return osmInBox(box(), 120_000);
}

async function duck() {
	const { DuckDBInstance } = await import('@duckdb/node-api');
	const db = await DuckDBInstance.create(':memory:');
	const c = await db.connect();
	await c.run('install httpfs; load httpfs;');

	return c;
}

/**
 * Foursquare's open dataset, from HuggingFace.
 *
 * Their S3 bucket refuses anonymous listing — it answers with LICENSE.txt and
 * nothing else — so the release is enumerated through HuggingFace's tree API,
 * which is where the dataset is actually published.
 *
 * BLOCKED, as of 2026-09: the parquet files now require a HuggingFace token.
 * `resolve/main/...parquet` answers 401 to an anonymous request, which reaches
 * DuckDB's httpfs as the opaque "HTTP 0" it reports on a failed fetch. To run
 * this, set a token: DuckDB wants `create secret (type huggingface, token
 * '...')`, or fetch the files with an `Authorization: Bearer` header and read
 * them locally. Until then Overture is the storable global source that works
 * without credentials, and it already carries the NYC places this was added
 * for. The query below is otherwise correct.
 */
async function fromFoursquare() {
	const [w, s, e, n] = box();
	const c = await duck();
	const HF = 'https://huggingface.co/api/datasets/foursquare/fsq-os-places/tree/main';
	const releases = await (await fetch(`${HF}/release`)).json();
	const latest = releases.map((r) => r.path).sort().at(-1);
	const files = await (await fetch(`${HF}/${latest}/places/parquet`)).json();
	process.stderr.write(`  foursquare ${latest}, ${files.length} files\n`);

	const url = files
		.map((f) => `'https://huggingface.co/datasets/foursquare/fsq-os-places/resolve/main/${f.path}'`)
		.join(',');

	const q = `
		select fsq_place_id, name, latitude as lat, longitude as lng, address, locality, region, country,
		       website, tel, fsq_category_labels
		from read_parquet([${url}])
		where longitude between ${w} and ${e} and latitude between ${s} and ${n}
	`;

	const r = await c.runAndReadAll(q);

	return r
		.getRowObjects()
		.filter((x) => x.name)
		.map((x) => ({
			source: 'foursquare',
			source_id: String(x.fsq_place_id),
			name: String(x.name).trim(),
			name_norm: normalize(String(x.name)),
			lat: Number(x.lat),
			lng: Number(x.lng),
			address: x.address ?? null,
			locality: x.locality ?? null,
			city: x.locality ?? null,
			region: x.region ?? null,
			country: x.country ?? null,
			// "Dining and Drinking > Restaurant > Thai Restaurant" — the leaf is
			// the cuisine, and the leaf is the last segment.
			cuisines: [tidy(String(x.fsq_category_labels ?? '').split('>').pop())].filter(Boolean),
			phone: x.tel ?? null,
			website: x.website ?? null,
		}));
}

// ---------------------------------------------------------------------------
// The run
// ---------------------------------------------------------------------------

const SOURCES = { dohmh: fromDohmh, nys: fromNys, overture: fromOverture, osm: fromOsm, foursquare: fromFoursquare };

if (!sourceName || !SOURCES[sourceName]) {
	console.error(
		`usage: npm run places:import -- <${Object.keys(SOURCES).join('|')}> [--bbox nyc | --near "Town, Country"] [--commit] [--prune]`,
	);
	process.exit(1);
}

await resolveBox();

const startedAt = new Date().toISOString();

const rows = (await SOURCES[sourceName]()).slice(0, limit ?? undefined);

console.error(`\n${rows.length} places from ${sourceName}.`);

for (const r of rows.slice(0, 8)) {
	console.error(`  ${r.name.slice(0, 34).padEnd(34)} ${r.lat.toFixed(4)}, ${r.lng.toFixed(4)}  ${r.cuisines[0] ?? ''}`);
}

if (!commit) {
	console.error('\nnothing written. re-run with --commit.');
	process.exit(0);
}

const url = process.env.SUPABASE_URL;

const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
	console.error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set to --commit');
	process.exit(1);
}

const db = createClient(url, key, { auth: { persistSession: false } });

// Upsert on (source, source_id): a re-import refreshes what moved and adds what
// is new, without ever making a second row for the same place.
const CHUNK = 500;

let written = 0;

for (let i = 0; i < rows.length; i += CHUNK) {
	const slice = rows.slice(i, i + CHUNK).map(({ on: _on, ...r }) => ({ ...r, imported_at: startedAt }));
	// Retry the write too: a single dropped connection here used to lose 500
	// places silently, since the loop moved on rather than trying again.
	let error = null;

	for (let attempt = 0; attempt < 4; attempt++) {
		({ error } = await db.from('place_sources').upsert(slice, { onConflict: 'source,source_id' }));

		if (!error) break;

		if (attempt < 3) await new Promise((r) => setTimeout(r, 1000 * 2 ** attempt));
	}

	if (error) {
		console.error(`  chunk ${i} failed after retries: ${error.message}`);
		continue;
	}

	written += slice.length;
	process.stderr.write(`  written ${written}/${rows.length}\r`);
}

console.error(`\n${written} rows in place_sources for ${sourceName}.`);

// Places this source no longer lists: everything of this source, in the box,
// that the run just now did not touch. Only after a run that wrote everything
// it read, or a flaky chunk would delete what it failed to refresh.
if (prune) {
	if (written !== rows.length) {
		console.error('not pruning: some chunks failed, so their rows would be lost.');
		process.exit(1);
	}

	// dohmh and nys are whole-city lists, read without a box.
	let del = db.from('place_sources').delete({ count: 'exact' }).eq('source', sourceName).lt('imported_at', startedAt);

	if (sourceName !== 'dohmh' && sourceName !== 'nys') {
		const [w, s, e, n] = box();
		del = del.gte('lng', w).lte('lng', e).gte('lat', s).lte('lat', n);
	}

	const { count, error } = await del;

	if (error) {
		console.error(`prune failed: ${error.message}`);
		process.exit(1);
	}

	console.error(`${count ?? 0} rows no longer in ${sourceName} removed.`);
}
