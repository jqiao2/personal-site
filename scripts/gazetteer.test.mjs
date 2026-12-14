// Title-casing the health department's block-capital names.
//
// The awning case is unrecoverable from all caps, so this only checks the
// guess is the sensible one: words up, interior small words down, apostrophes
// and digits left where they are.
//
// Run: node --import ./scripts/ts-hook.mjs scripts/gazetteer.test.mjs
import assert from 'node:assert/strict';

// gazetteer.ts pulls in the Supabase client at load; give it something to
// construct so importing the pure helper needs no real credentials.
process.env.SUPABASE_URL ??= 'http://localhost';

process.env.SUPABASE_ANON_KEY ??= 'test';

process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'test';

const { titleCaseName } = await import('../src/lib/gazetteer.ts');

const cases = [
	['SABOR LATINO SPANISH AMERICAN', 'Sabor Latino Spanish American'],
	['POKE BOWL STATION', 'Poke Bowl Station'],
	["POKE N' ROLL", "Poke N' Roll"],
	['99 FAVOR TASTE', '99 Favor Taste'],
	['OKI POKE & RAMEN', 'Oki Poke & Ramen'],
	['HOUSE OF THE DRAGON', 'House of the Dragon'],
	['TAQUERIA EL FOGON', 'Taqueria el Fogon'],
	["WU'S WONTON KING", "Wu's Wonton King"],
	// First and last word keep their capital even when they are small words.
	['THE HOUSE', 'The House'],
	// Acronyms stay shouting.
	['KPOT KOREAN BBQ & HOT POT', 'Kpot Korean BBQ & Hot Pot'],
];

for (const [raw, want] of cases) {
	assert.equal(titleCaseName(raw), want, `${raw} → ${titleCaseName(raw)} (wanted ${want})`);
}

console.log(`ok — ${cases.length} names title-cased`);

// ---------------------------------------------------------------------------
// One place, several sources
// ---------------------------------------------------------------------------
const { mergeSamePlaces, samePlace } = await import('../src/lib/place-match.ts');

const { borrowWhere } = await import('../src/lib/area-fill.ts');

/** A row `m` meters north of a fixed corner in Manhattan. */
function row(source, name, m = 0, extra = {}) {
	return {
		id: Math.floor(Math.random() * 1e9),
		source,
		sources: [source],
		sourceLabel: source,
		name,
		lat: 40.7138 + m / 111_320,
		lng: -73.9903,
		address: null,
		locality: null,
		city: null,
		region: null,
		country: null,
		cuisines: [],
		phone: null,
		website: null,
		distance: null,
		...extra,
	};
}

// Same name, nearby, different sources: one place.
assert.ok(samePlace(row('dohmh', "Joe's Pizza"), row('overture', "JOE'S PIZZA", 80)));

// Same source never merges: two permits in one food hall stay two.
assert.ok(!samePlace(row('overture', "Joe's Pizza"), row('overture', "Joe's Pizza", 10)));

// A chain's branches a few blocks apart stay apart.
assert.ok(!samePlace(row('dohmh', 'Daily Provisions'), row('overture', 'Daily Provisions', 400)));

// One name inside the other, at the same door.
assert.ok(samePlace(row('dohmh', 'Sabor Latino Spanish American'), row('overture', 'Sabor Latino', 20)));

// ...but not across the street: Win Son and Win Son Bakery are 30 m apart and
// two places, told apart by their street numbers.
assert.ok(
	!samePlace(
		row('overture', 'Win Son', 0, { address: '159 Graham Ave' }),
		row('dohmh', 'Win Son Bakery', 30, { address: '164 GRAHAM AVENUE' }),
	),
);

// The same name at different street numbers is two branches.
assert.ok(
	!samePlace(
		row('dohmh', "JOE'S PIZZA", 0, { address: '1435 BROADWAY' }),
		row('overture', "Joe's Pizza", 60, { address: '1441 Broadway' }),
	),
);

// Street numbers agree across spellings: "95-35 40 ROAD" and "95-35 40th Rd".
assert.ok(
	samePlace(
		row('dohmh', 'Sabor Latino', 0, { address: '95-35 40 ROAD' }),
		row('overture', 'Sabor Latino', 10, { address: '95-35 40th Rd' }),
	),
);

// A one-word name inside another is too weak to merge on.
assert.ok(!samePlace(row('overture', 'Bagels'), row('dohmh', 'Best Bagels', 5)));

// Same phone, different names: the city's DBA and the awning.
assert.ok(
	samePlace(
		row('dohmh', 'Unlimited Opportunity Inc', 0, { phone: '7185550100' }),
		row('overture', 'Bagels & Grill', 60, { phone: '+1 718-555-0100' }),
	),
);

{
	const merged = mergeSamePlaces([
		row('dohmh', 'Sabor Latino Spanish American', 0, {
			locality: 'Brooklyn',
			city: 'New York',
			address: '123 5th Ave',
			cuisines: ['Spanish'],
		}),
		row('overture', 'Sabor Latino', 20, { city: 'Brooklyn', cuisines: ['Restaurant'], website: 'https://example.com' }),
		row('nys', 'Sabor Latino Spanish American', 5),
		row('overture', 'Somewhere Else', 3000),
	]);

	assert.equal(merged.length, 2, 'three sources of one place fold into one row');
	const [m] = merged;
	assert.equal(m.name, 'Sabor Latino', 'shows the cased name');
	assert.deepEqual(m.sources, ['overture', 'nys', 'dohmh']);
	assert.equal(m.locality, 'Brooklyn', "keeps the city's borough");
	assert.equal(m.lat, 40.7138, "keeps the health department's point");
	assert.deepEqual(m.cuisines, ['Spanish'], 'drops a generic category once a specific one is known');
	assert.equal(m.website, 'https://example.com');
	assert.ok(m.aliases.includes('Sabor Latino Spanish American'), 'still answers to the long name');
}

{
	const [osm] = borrowWhere(
		[row('osm', 'Carney’s', 0)],
		[row('overture', 'Far', 5000, { city: 'Far', country: 'US' }), row('overture', 'Near', 50, { city: 'Cape May', region: 'NJ', country: 'US' })],
	);

	assert.equal(osm.city, 'Cape May', 'an OSM row borrows the nearest Overture city');
	assert.equal(osm.region, 'NJ');
}

console.log('ok — same place across sources merges, different places do not');
