// Puts the flight poster's city library on a map: writes slug → airport and
// coordinates into src/data/flight-poster-places.json, which the admin page's
// Library map reads.
//
// The board reports each poster as just { slug, name }, and those names are the
// municipalities of the airports the posters were packed for (OurAirports'
// `municipality` column, hence "Ferno" for Milan Malpensa and "Dulles"). So each
// one is matched back to an airport:
//   1. OVERRIDES, for names that are an island or region rather than a town, or
//      that match the wrong town;
//   2. a slug ending in an IATA code (london-lhr, portland-pwm) is that airport;
//   3. otherwise the scheduled-service airport whose municipality is the name
//      (the part before any comma), large before medium before small, and among
//      equals the one nearest New York, where the board watches the sky.
// A city nothing matches is left out and the page lists it under the map.
//
// Run after packing new posters:
//   curl -sSLo tmp/airports.csv https://raw.githubusercontent.com/davidmegginson/ourairports-data/main/airports.csv
//   node --env-file=.env scripts/generate-flight-poster-places.mjs tmp/airports.csv
// The city list comes from the flight_poster row; pass a JSON file of
// [{ slug, name }] as a second argument to use that instead.

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const OUT = path.join(fileURLToPath(new URL('.', import.meta.url)), '..', 'src', 'data', 'flight-poster-places.json');

/** Names that are an island, country or region, not an airport's municipality. */
const OVERRIDES = {
	antigua: 'ANU',
	aruba: 'AUA',
	barbados: 'BGI',
	'cura-ao': 'CUR',
	'grand-bahama': 'FPO',
	'grand-cayman': 'GCM',
	grenada: 'GND',
	guadeloupe: 'PTP',
	'hilton-head': 'HHH',
	'honolulu-oahu': 'HNL',
	liberia: 'LIR',
	luxembourg: 'LUX',
	malta: 'MLA',
	'martha-s-vineyard': 'MVY',
	martinique: 'FDF',
	'northwest-arkansas': 'XNA',
	'orange-county': 'SNA',
	'saint-lucia': 'UVF',
	'sint-maarten': 'SXM',
	'st-kitts': 'SKB',
	'st-thomas': 'STT',
	'st-vincent': 'SVD',
	tobago: 'TAB',
	'turks-and-caicos': 'PLS',
	'dallas-fort-worth': 'DFW',
	'raleigh-durham': 'RDU',
	'hong-kong': 'HKG',
	singapore: 'SIN',
	'tel-aviv': 'TLV',
	vail: 'EGE',
	'gautam-buddha-nagar': 'DXN',
	'ciudad-de-la-costa': 'MVD',
	'kuta-badung': 'DPS',
	'spata-artemida': 'ATH',
	'ingliston-edinburgh': 'EDI',
	'leeds-west-yorkshire': 'LBA',
	'nice-alpes-maritimes': 'NCE',
	'marignane-bouches-du-rh-ne': 'MRS',
	'colombier-saugnieu-rh-ne': 'LYS',
	taipei: 'TPE',
	// Where the town match lands on the wrong place of that name (Barcelona,
	// Venezuela; Palma, Mozambique), a far-out secondary field (Frankfurt-Hahn,
	// Västerås for Stockholm), or a town OurAirports files under another name.
	barcelona: 'BCN',
	bridgeport: 'BDR',
	'frankfurt-am-main': 'FRA',
	amman: 'AMM',
	greenville: 'GSP',
	johannesburg: 'JNB',
	'mexico-city': 'MEX',
	'montego-bay': 'MBJ',
	newcastle: 'NCL',
	oxford: 'OXC',
	palma: 'PMI',
	'san-jos': 'SJO',
	'san-jose': 'SJC',
	santiago: 'STI',
	stockholm: 'ARN',
	adana: 'ADA',
	cologne: 'CGN',
	leipzig: 'LEJ',
	'li-ge': 'LGG',
	'los-cabos': 'SJD',
	ramstein: 'RMS',
	'rzesz-w': 'RZE',
	'test-pattern': null,
	westhampton: 'FOK',
};

const RANK = { large_airport: 0, medium_airport: 1, small_airport: 2 };

const HOME = { lat: 40.754, lon: -74.002 };

function parseCsv(text) {
	const rows = [];

	let row = [];

	let field = '';

	let quoted = false;

	for (let i = 0; i < text.length; i++) {
		const ch = text[i];

		if (quoted) {
			if (ch === '"' && text[i + 1] === '"') {
				field += '"';
				i++;
			} else if (ch === '"') quoted = false;
			else field += ch;
		} else if (ch === '"') quoted = true;
		else if (ch === ',') {
			row.push(field);
			field = '';
		} else if (ch === '\n') {
			row.push(field);
			rows.push(row);
			row = [];
			field = '';
		} else if (ch !== '\r') field += ch;
	}

	if (field || row.length) rows.push([...row, field]);
	const [head, ...body] = rows;

	return body.map((r) => Object.fromEntries(head.map((h, j) => [h, r[j] ?? ''])));
}

const fold = (s) =>
	s
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();

function km(a, b) {
	const rad = Math.PI / 180;

	const h =
		Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
		Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lon - a.lon) * rad) / 2) ** 2;

	return 12742 * Math.asin(Math.sqrt(h));
}

async function loadCities(file) {
	if (file) return JSON.parse(fs.readFileSync(file, 'utf8'));
	const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;

	if (!url || !key) throw new Error('pass a cities JSON file, or run with --env-file=.env');

	const res = await fetch(`${url}/rest/v1/flight_poster?id=eq.1&select=cities`, {
		headers: { apikey: key, authorization: `Bearer ${key}` },
	});

	if (!res.ok) throw new Error(`supabase ${res.status}`);

	return (await res.json())[0].cities;
}

const [csvPath, citiesPath] = process.argv.slice(2);

if (!csvPath) throw new Error('usage: generate-flight-poster-places.mjs airports.csv [cities.json]');

const airports = parseCsv(fs.readFileSync(csvPath, 'utf8'))
	.filter((a) => a.iata_code && a.type in RANK)
	.map((a) => ({
		iata: a.iata_code,
		type: a.type,
		scheduled: a.scheduled_service === 'yes',
		// "Paris (Roissy-en-France, Val-d'Oise)", "Providence/Warwick": each piece names the town.
		towns: [
			...new Set(
				[a.municipality, a.municipality.split('(')[0], ...a.municipality.split('(')[0].split('/')].flatMap((t) => fold(t) || []),
			),
		],
		lat: Number(a.latitude_deg),
		lon: Number(a.longitude_deg),
	}));

const byIata = new Map(airports.map((a) => [a.iata, a]));

const byTown = new Map();

for (const a of airports) {
	for (const t of a.towns) {
		if (!byTown.has(t)) byTown.set(t, []);
		byTown.get(t).push(a);
	}
}

// Scheduled service first (Pituffik's base has none, but is still the place).
for (const list of byTown.values())
	list.sort((a, b) => b.scheduled - a.scheduled || RANK[a.type] - RANK[b.type] || km(HOME, a) - km(HOME, b));

function match({ slug, name }) {
	// First, because a slug can end in letters that are some other airport's code
	// (san-jos is San José, not JOS in Nigeria).
	if (slug in OVERRIDES) return OVERRIDES[slug] && byIata.get(OVERRIDES[slug]);

	const tail = slug.match(/-([a-z]{3})$/)?.[1]?.toUpperCase();

	if (tail && byIata.has(tail)) return byIata.get(tail);

	const town = fold(name.split(',')[0]);

	const exact = byTown.get(town)?.[0] ?? byTown.get(fold(name))?.[0];

	if (exact) return exact;

	// "Palma" → "Palma de Mallorca": a scheduled airport whose town starts with the name.
	const longer = [...byTown.entries()]
		.filter(([t]) => t.startsWith(`${town} `))
		.flatMap(([, list]) => list.filter((a) => a.scheduled && a.type !== 'small_airport'));

	return longer.sort((a, b) => RANK[a.type] - RANK[b.type] || km(HOME, a) - km(HOME, b))[0];
}

const cities = await loadCities(citiesPath);

const places = {};

const missed = [];

for (const c of cities) {
	const a = match(c);

	if (a) places[c.slug] = { iata: a.iata, lat: Math.round(a.lat * 100) / 100, lon: Math.round(a.lon * 100) / 100 };
	else missed.push(c.name);
}

fs.writeFileSync(OUT, `${JSON.stringify(places, null, '\t')}\n`);

console.log(`${Object.keys(places).length} of ${cities.length} placed → ${path.relative(process.cwd(), OUT)}`);

if (missed.length) console.log(`unplaced: ${missed.join(', ')}`);
