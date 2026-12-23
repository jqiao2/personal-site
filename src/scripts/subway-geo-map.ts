// /subway's map: the schematic network's stations and per-service segments
// (subway-data.js ids, so the saved log keys stay the same) drawn over a real
// map of the city.
//
// Geometry comes from subway-geo.js (scripts/generate-subway-geo.mjs): every
// segment is its service's real OSM track between the two stations, cut into
// pieces whose `o` is its slot among the services sharing that stretch — so a
// line shifts gradually where its bundle changes instead of stepping.
//
// Parallel services fan apart with `line-offset`, which is in screen pixels, so
// the bundle keeps a constant on-screen width at any zoom. The generator reads each slot against its piece's own
// direction, so the offset's sign means the same side for every member.
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// See RestaurantMap.astro: the tile worker has to go through Vite's worker build.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import { menuBasemap, SUBWAY_MAP_TOKENS } from '../lib/map-style';
import { SEGMENTS, STATIONS } from './subway-data.js';
import { LINES, LINKS, STOPS } from './subway-geo.js';
import { RR_LINES, RR_SEGS, RR_STATIONS } from './regional-rail.js';

maplibregl.setWorkerUrl(maplibreWorkerUrl);

type Marks = { st: Record<string, 1>; seg: Record<string, 1> };

/** The ride being picked: the segments it covers and its end stations. */
type RidePick = { segs: string[]; sts: (number | string)[] };

const on: maplibregl.ExpressionSpecification = ['boolean', ['feature-state', 'on'], false];

// the ride being picked (subway-ride.ts): its track drawn bright over everything, its ends ringed
const picked: maplibregl.ExpressionSpecification = ['boolean', ['feature-state', 'pick'], false];

const PICK = '#d9b45a'; // the page's gold

// the line picked in the sidebar (highlight()): drawn bright over everything else, dimmed
const lit: maplibregl.ExpressionSpecification = ['boolean', ['feature-state', 'hl'], false];

const DIM = 0.22;

const HL_REACH = 16; // px: how far a click finds a highlighted line's station

// Unridden track is the service color faded into the (dark) ground, as the
// diagram fades it into its pale one. An opaque color rather than line-opacity:
// a segment is several pieces, and translucent pieces darken where their round
// ends overlap — a dotted line.
function fade(hex: string) {
	const ground = [0x1a, 0x1c, 0x1e];

	return '#' + ground.map((g, j) => Math.round(parseInt(hex.slice(1 + j * 2, 3 + j * 2), 16) * 0.55 + g * 0.45).toString(16).padStart(2, '0')).join('');
}

// on the dark ground a visited marker is the light one
const INK = '#ecebe6', EDGE = '#80878b';

function lineGeoJSON() {
	return {
		type: 'FeatureCollection' as const,
		// a few phantom schematic links have no track and are left off (see the generator)
		// One feature per piece; a segment's pieces share its id, so feature-state
		// (ridden) and clicks treat them as one line.
		features: SEGMENTS.flatMap((sg) =>
			(LINES[sg.id] ?? []).map((piece) => ({
				type: 'Feature' as const,
				properties: { id: sg.id, o: piece.o, color: sg.color, faded: fade(sg.color) },
				geometry: { type: 'LineString' as const, coordinates: piece.c },
			})),
		),
	};
}

// One marker per platform a station's services use, all sharing the station id,
// so marking a complex visited fills every one of its platforms. Only the
// busiest platform carries the name, so a complex is labeled once.
const names = Object.fromEntries(STATIONS.map((s) => [s.id, s.name]));

// Which services stop at each platform (",A,C,E,"), so a highlighted line lights
// its own platform of a complex (Fulton St's 2/3, not its A/C): a segment's end
// belongs to the platform of its station nearest where its track ends.
const platformSvcs = new Map<(typeof STOPS)[number], Set<string>>();

for (const sg of SEGMENTS) {
	const pieces = LINES[sg.id];

	if (!pieces?.length) continue;

	for (const [st, end] of [[sg.a, pieces[0].c[0]], [sg.b, pieces.at(-1)!.c.at(-1)!]] as const) {
		let best: (typeof STOPS)[number] | null = null, bestD = Infinity;

		for (const p of STOPS) {
			if (p.id !== st) continue;
			const d = Math.hypot(p.c[0] - end[0], p.c[1] - end[1]);

			if (d < bestD) { bestD = d; best = p; }
		}

		if (!best) continue;

		if (!platformSvcs.has(best)) platformSvcs.set(best, new Set());
		platformSvcs.get(best)!.add(sg.svc);
	}
}

function stationGeoJSON() {
	const labeled = new Set<number>();

	return {
		type: 'FeatureCollection' as const,
		features: [...STOPS].sort((a, b) => b.n - a.n).map((p) => {
			const first = !labeled.has(p.id);
			labeled.add(p.id);

			return {
				type: 'Feature' as const,
				// `nm` on every platform: a highlighted line labels its own platform of a complex
				properties: { id: p.id, name: first ? names[p.id] : '', nm: names[p.id], n: p.n, svcs: ',' + [...(platformSvcs.get(p) ?? [])].join(',') + ',' },
				geometry: { type: 'Point' as const, coordinates: p.c },
			};
		}),
	};
}

const RR_SEG_IDS = new Set(RR_SEGS.map((sg) => sg.id)), RR_ST_IDS = new Set(RR_STATIONS.map((st) => st.id));

const rrColor = Object.fromEntries(RR_LINES.map((l) => [l.id, l.color]));

const rrFerry = new Set(RR_LINES.filter((l) => l.ferry).map((l) => l.id));

function rrLineGeoJSON() {
	return {
		type: 'FeatureCollection' as const,
		features: RR_SEGS.flatMap((sg) =>
			sg.p.map((piece) => ({
				type: 'Feature' as const,
				properties: { id: sg.id, o: piece.o, color: rrColor[sg.l], faded: fade(rrColor[sg.l]), ferry: rrFerry.has(sg.l) },
				geometry: { type: 'LineString' as const, coordinates: piece.c },
			})),
		),
	};
}

function rrStationGeoJSON() {
	return {
		type: 'FeatureCollection' as const,
		features: RR_STATIONS.map((st) => ({ type: 'Feature' as const, properties: { id: st.id, name: st.name }, geometry: { type: 'Point' as const, coordinates: st.c } })),
	};
}

function linkGeoJSON() {
	return {
		type: 'FeatureCollection' as const,
		features: LINKS.map((l) => ({
			type: 'Feature' as const,
			properties: { id: l.id },
			geometry: { type: 'LineString' as const, coordinates: l.c },
		})),
	};
}

// a slot is a little wider than a line, so neighbors keep a visible gap
const offset: maplibregl.ExpressionSpecification = ['interpolate', ['linear'], ['zoom'], 10, ['*', ['get', 'o'], 2.6], 13, ['*', ['get', 'o'], 4], 16, ['*', ['get', 'o'], 6.4]];

/** What the cursor is over: a subway segment/station, or a regional one (`rseg`/`rst`). */
export type GeoHit = { kind: 'rseg' | 'rst'; id: string } | { kind: 'seg'; id: string; all: string[] } | { kind: 'st'; id: number };

export function mountGeoMap(el: HTMLElement, key: string, onSeg: (id: string) => void, onSt: (id: number | string) => void, onHover: (h: GeoHit | null, e: MouseEvent) => void) {
	const t = SUBWAY_MAP_TOKENS;

	const style = key
		? menuBasemap(key, t)
		: { version: 8 as const, sources: {}, layers: [{ id: 'ground', type: 'background' as const, paint: { 'background-color': t.land } }] };

	const lons = STOPS.map((p) => p.c[0]), lats = STOPS.map((p) => p.c[1]);

	const map = new maplibregl.Map({
		container: el,
		// SAFETY: both branches are complete v8 styles; TS only loses the layer-type literals.
		style: style as maplibregl.StyleSpecification,
		bounds: [Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)],
		fitBoundsOptions: { padding: 30 },
		// wide enough for the commuter lines' far ends (Trenton, Montauk, Poughkeepsie)
		maxBounds: [-75.2, 39.9, -71.6, 42.0],
		dragRotate: false,
		pitchWithRotate: false,
	});

	map.touchZoomRotate.disableRotation();
	map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');

	let loaded = false, pending: Marks | null = null, pick: RidePick = { segs: [], sts: [] };

	// Zoomed out past this, stations are hidden and only the lines show: subway and
	// regional alike, so the whole region reads as a network rather than a rash of dots.
	const ST_MIN = 9;

	map.on('load', () => {
		// tolerance 0: the tiler otherwise simplifies per zoom and drops features that
		// are tiny at that zoom — zoomed out, the few-meter pieces a slide through a
		// curve is drawn in vanished and left gaps in the lines
		map.addSource('seg', { type: 'geojson', data: lineGeoJSON(), promoteId: 'id', tolerance: 0 });
		map.addSource('st', { type: 'geojson', data: stationGeoJSON(), promoteId: 'id' });

		// PATH, NJ Transit, Metro-North, the LIRR and the ferries (regional-rail.js),
		// logged like the subway and drawn the same way, a little thinner, under it.
		// A ferry's course is dashed, the map's usual way of saying "by water".
		map.addSource('rr', { type: 'geojson', data: rrLineGeoJSON(), promoteId: 'id', tolerance: 0 });
		map.addSource('rr-st', { type: 'geojson', data: rrStationGeoJSON(), promoteId: 'id' });

		// A railroad's lines share their trunk's track exactly (generate-regional-rail.mjs),
		// one feature per line on top of each other, so the ridden one may sit under
		// an unridden one. Every line is drawn faded first, then the ridden ones over
		// it at full color.
		for (const ridden of [false, true]) {
			for (const ferry of [false, true]) {
				const paint: maplibregl.LineLayerSpecification['paint'] = {
					'line-color': ridden ? ['get', 'color'] : ['get', 'faded'],
					'line-width': ridden ? ['interpolate', ['linear'], ['zoom'], 8, 2, 13, 3.2, 16, 4.8] : ['interpolate', ['linear'], ['zoom'], 8, 1.4, 13, 2.5, 16, 4],
					'line-offset': offset,
				};

				if (ridden) paint['line-opacity'] = ['case', on, 1, 0];

				if (ferry) paint['line-dasharray'] = [2, 1.4];

				map.addLayer({
					id: 'rr' + (ferry ? '-ferry' : '') + (ridden ? '-on' : ''),
					type: 'line',
					source: 'rr',
					filter: ['==', ['get', 'ferry'], ferry],
					layout: { 'line-cap': ferry ? 'butt' : 'round', 'line-join': 'round' },
					paint,
				});
			}
		}

		map.addLayer({
			id: 'rr-hit',
			type: 'line',
			source: 'rr',
			paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 9, 'line-offset': offset },
		});

		// Services of one color share a trunk's one line (generate-subway-geo.mjs), on
		// top of each other, so as with the regional lines every service is drawn
		// faded first and the ridden ones over it.
		for (const ridden of [false, true]) {
			map.addLayer({
				id: ridden ? 'seg-on' : 'seg',
				type: 'line',
				source: 'seg',
				layout: { 'line-cap': 'round', 'line-join': 'round' },
				paint: {
					'line-color': ridden ? ['get', 'color'] : ['get', 'faded'],
					'line-opacity': ridden ? ['case', on, 1, 0] : 1,
					'line-width': ridden ? ['interpolate', ['linear'], ['zoom'], 10, 2.4, 13, 3.6, 16, 5.5] : ['interpolate', ['linear'], ['zoom'], 10, 2, 13, 3, 16, 4.6],
					'line-offset': offset,
				},
			});
		}

		map.addLayer({
			id: 'seg-hit',
			type: 'line',
			source: 'seg',
			paint: { 'line-color': '#000', 'line-opacity': 0, 'line-width': 9, 'line-offset': offset },
		});

		// the line picked in the sidebar, wider, over the dimmed rest: unridden
		// stretches faded, then the ridden ones at full color over them (a shared
		// regional trunk is one feature per line, stacked)
		for (const src of ['rr', 'seg']) {
			for (const ridden of [false, true]) {
				map.addLayer({
					id: src + '-hl' + (ridden ? '-on' : ''),
					type: 'line',
					source: src,
					layout: { 'line-cap': 'round', 'line-join': 'round' },
					paint: {
						'line-color': ridden ? ['get', 'color'] : ['get', 'faded'],
						'line-opacity': ['case', ['all', lit, ridden ? on : true], 1, 0],
						'line-width': ['interpolate', ['linear'], ['zoom'], 8, 2.6, 13, 4.2, 16, 6.4],
						'line-offset': offset,
					},
				});
			}
		}

		// the ride being picked, over every line: a pale casing, then the line at full color
		for (const src of ['rr', 'seg']) {
			map.addLayer({
				id: src + '-pick-casing',
				type: 'line',
				source: src,
				layout: { 'line-cap': 'round', 'line-join': 'round' },
				paint: { 'line-color': PICK, 'line-opacity': ['case', picked, 1, 0], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 6, 13, 8, 16, 11], 'line-offset': offset },
			});
			map.addLayer({
				id: src + '-pick',
				type: 'line',
				source: src,
				layout: { 'line-cap': 'round', 'line-join': 'round' },
				paint: { 'line-color': ['get', 'color'], 'line-opacity': ['case', picked, 1, 0], 'line-width': ['interpolate', ['linear'], ['zoom'], 10, 2.6, 13, 3.8, 16, 5.6], 'line-offset': offset },
			});
		}

		// a complex's platforms joined by a walkway, drawn like the markers it links
		map.addSource('link', { type: 'geojson', data: linkGeoJSON(), promoteId: 'id' });

		const links: [string, number, string][] = [['link-edge', 7, EDGE], ['link', 4.4, t.land]];

		for (const [id, width, off] of links) {
			map.addLayer({
				id,
				type: 'line',
				source: 'link',
				minzoom: ST_MIN,
				layout: { 'line-cap': 'round' },
				paint: {
					'line-color': ['case', on, INK, off],
					'line-width': ['interpolate', ['linear'], ['zoom'], 11, width * 0.45, 16, width * 1.4],
				},
			});
		}

		map.addLayer({
			id: 'rr-st',
			type: 'circle',
			source: 'rr-st',
			minzoom: ST_MIN,
			paint: {
				'circle-radius': ['interpolate', ['linear'], ['zoom'], 9, ['case', picked, 4, 1.8], 16, ['case', picked, 8, 5.5]],
				'circle-color': ['case', on, INK, t.land],
				'circle-stroke-color': ['case', picked, PICK, on, INK, EDGE],
				'circle-stroke-width': ['case', picked, 3, 1.2],
			},
		});

		map.addLayer({
			id: 'st',
			type: 'circle',
			source: 'st',
			minzoom: ST_MIN,
			paint: {
				'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, ['case', ['>', ['get', 'n'], 2], 3.2, 2.4], 16, ['case', ['>', ['get', 'n'], 2], 8, 6]],
				'circle-color': ['case', on, INK, t.land],
				'circle-stroke-color': ['case', picked, PICK, on, INK, EDGE],
				'circle-stroke-width': ['case', picked, 3, 1.3],
			},
		});

		// labels need the tile server's glyphs, so only with a key
		if (key) {
			map.addLayer({
				id: 'st-label',
				type: 'symbol',
				source: 'st',
				minzoom: 13,
				layout: {
					'text-field': ['get', 'name'],
					'text-font': ['Noto Sans Medium'],
					'text-size': 11,
					'text-anchor': 'left',
					'text-offset': [0.9, 0],
					'text-optional': true,
				},
				paint: { 'text-color': '#d9d7d1', 'text-halo-color': t.land, 'text-halo-width': 1.5 },
			});
		}

		if (key) {
			map.addLayer({
				id: 'rr-st-label',
				type: 'symbol',
				source: 'rr-st',
				minzoom: 12,
				layout: { 'text-field': ['get', 'name'], 'text-font': ['Noto Sans Medium'], 'text-size': 10.5, 'text-anchor': 'left', 'text-offset': [0.8, 0], 'text-optional': true },
				paint: { 'text-color': '#bdbab3', 'text-halo-color': t.land, 'text-halo-width': 1.5 },
			});
		}

		loaded = true;

		if (pending) show(pending);
		else paintHl();
	});

	// a station sits on top of its lines, so it wins a click
	function hitAt(p: maplibregl.Point) {
		const box: [maplibregl.PointLike, maplibregl.PointLike] = [[p.x - 4, p.y - 4], [p.x + 4, p.y + 4]];

		// the nearest station under the cursor, subway or regional: at Penn Station and
		// Jamaica the LIRR's marker sits a few pixels from the subway's
		const near = (f: maplibregl.MapGeoJSONFeature) => {
			// SAFETY: both station sources hold only Point features.
			const q = map.project((f.geometry as { coordinates: [number, number] }).coordinates);

			return Math.hypot(q.x - p.x, q.y - p.y);
		};

		// While a line is highlighted its own stations reach further (HL_REACH px), so a
		// click near the line lands on them; anywhere else the usual small box still
		// finds any station.
		const ofLine = (f: maplibregl.MapGeoJSONFeature) => !!hl && (f.layer.id === 'st' ? (hl.svcs ? hl.svcs.some((v) => String(f.properties.svcs).includes(',' + v + ',')) : false) : hl.sts.map(String).includes(String(f.properties.id)));
		const wide: [maplibregl.PointLike, maplibregl.PointLike] = [[p.x - HL_REACH, p.y - HL_REACH], [p.x + HL_REACH, p.y + HL_REACH]];
		const mine = hl ? map.queryRenderedFeatures(wide, { layers: ['st', 'rr-st'] }).filter((f) => ofLine(f) && near(f) <= HL_REACH) : [];
		// zoomed out past ST_MIN only the highlighted line's stations are drawn, so only they can be hit
		const shown = (f: maplibregl.MapGeoJSONFeature) => map.getZoom() >= ST_MIN || ofLine(f);
		const station = (mine.length ? mine : map.queryRenderedFeatures(box, { layers: ['st', 'rr-st'] }).filter(shown)).sort((a, b) => near(a) - near(b))[0];

		if (station?.layer.id === 'st') {
			// SAFETY: stationGeoJSON sets `id` to the numeric station id.
			return { kind: 'st' as const, id: station.properties.id as number };
		}

		if (station) {
			// SAFETY: rrStationGeoJSON sets `id` to the string station id ("li:12").
			return { kind: 'rst' as const, id: station.properties.id as string };
		}

		// every service drawn here: a trunk's services share its one line
		// SAFETY: lineGeoJSON sets `id` to the string segment id.
		const sgs = [...new Set(map.queryRenderedFeatures(p, { layers: ['seg-hit'] }).map((f) => f.properties.id as string))];

		if (sgs.length) return { kind: 'seg' as const, id: sgs[0], all: sgs };

		const rsg = map.queryRenderedFeatures(p, { layers: ['rr-hit'] })[0];

		// SAFETY: rrLineGeoJSON sets `id` to the string segment id ("PJ|li:1|li:2").
		return rsg ? { kind: 'rseg' as const, id: rsg.properties.id as string } : null;
	}

	map.on('click', (e) => {
		if (!loaded) return;
		const h = hitAt(e.point);

		if (h?.kind === 'st' || h?.kind === 'rst') onSt(h.id);
		else if (h) onSeg(h.id);
	});

	// a line or station under the cursor shows its bullets (not while panning)
	map.on('mousemove', (e) => {
		if (!loaded) return;
		const h = hitAt(e.point);
		map.getCanvas().style.cursor = h ? 'pointer' : '';
		onHover(e.originalEvent.buttons ? null : h, e.originalEvent);
	});

	map.on('mouseout', (e) => onHover(null, e.originalEvent));

	function show(marks: Marks) {
		if (!loaded) { pending = marks;

 return; }

		map.removeFeatureState({ source: 'seg' });
		map.removeFeatureState({ source: 'st' });
		map.removeFeatureState({ source: 'link' });
		map.removeFeatureState({ source: 'rr' });
		map.removeFeatureState({ source: 'rr-st' });

		for (const id in marks.seg) map.setFeatureState({ source: RR_SEG_IDS.has(id) ? 'rr' : 'seg', id }, { on: true });

		for (const id in marks.st) {
			if (RR_ST_IDS.has(id)) { map.setFeatureState({ source: 'rr-st', id }, { on: true }); continue; }

			map.setFeatureState({ source: 'st', id: Number(id) }, { on: true });
			map.setFeatureState({ source: 'link', id: Number(id) }, { on: true });
		}

		paintPick();
		paintHl();
	}

	// feature-state merges, so `pick` sits beside `on` and show() clearing both puts it back
	function paintPick() {
		for (const id of pick.segs) map.setFeatureState({ source: RR_SEG_IDS.has(id) ? 'rr' : 'seg', id }, { pick: true });

		for (const id of pick.sts) map.setFeatureState(RR_ST_IDS.has(String(id)) ? { source: 'rr-st', id } : { source: 'st', id: Number(id) }, { pick: true });
	}

	/** Light up the ride being picked: its segments and its end stations. */
	function preview(segs: string[], sts: (number | string)[]) {
		if (loaded) {
			for (const id of pick.segs) map.setFeatureState({ source: RR_SEG_IDS.has(id) ? 'rr' : 'seg', id }, { pick: false });

			for (const id of pick.sts) map.setFeatureState(RR_ST_IDS.has(String(id)) ? { source: 'rr-st', id } : { source: 'st', id: Number(id) }, { pick: false });
		}

		pick = { segs, sts };

		if (loaded) paintPick();
	}

	// ---- the line picked in the sidebar ----
	let hl: { segs: string[]; sts: (number | string)[]; svcs?: string[] } | null = null;

	// a platform one of the highlighted services stops at
	const ofSvcs = (svcs: string[]): maplibregl.ExpressionSpecification => ['any', ...svcs.map((v): maplibregl.ExpressionSpecification => ['in', ',' + v + ',', ['get', 'svcs']])];

	// what dims while a line is picked, and how: [layer, paint property]
	const DIMMED: [string, string][] = [
		['seg', 'line-opacity'], ['rr', 'line-opacity'], ['rr-ferry', 'line-opacity'],
	];

	function paintHl() {
		for (const [layer, prop] of DIMMED) {
			// SAFETY: every entry names a paint property of its layer's type.
			map.setPaintProperty(layer, prop as 'line-opacity', hl ? ['case', lit, 1, DIM] : 1);
		}

		// A highlighted line's stations show at every zoom; the rest only from ST_MIN in,
		// as usual.
		for (const layer of ['st', 'rr-st']) map.setLayerZoomRange(layer, hl ? 0 : ST_MIN, 24);

		for (const prop of ['circle-opacity', 'circle-stroke-opacity'] as const) map.setPaintProperty('rr-st', prop, hl ? ['step', ['zoom'], ['case', lit, 1, 0], ST_MIN, ['case', lit, 1, DIM]] : 1);

		// a subway line lights its own platforms only; a complex's walkways dim
		const mine: maplibregl.ExpressionSpecification | number = hl?.svcs ? ['case', ofSvcs(hl.svcs), 1, DIM] : hl ? DIM : 1;
		const mineOut: maplibregl.ExpressionSpecification | number = hl?.svcs ? ['step', ['zoom'], ['case', ofSvcs(hl.svcs), 1, 0], ST_MIN, mine] : hl ? ['step', ['zoom'], 0, ST_MIN, mine] : mine;

		for (const prop of ['circle-opacity', 'circle-stroke-opacity'] as const) map.setPaintProperty('st', prop, mineOut);

		for (const layer of ['link', 'link-edge']) map.setPaintProperty(layer, 'line-opacity', hl ? DIM : 1);

		// Labels: a highlighted line's own stations only, from further out; otherwise
		// the usual ones. A highlighted line's labels show at every zoom, crowded ones
		// dropped by the usual collision. (Only drawn with a tile key, which brings the glyphs.)
		if (map.getLayer('st-label')) {
			const mineSt: maplibregl.FilterSpecification = hl?.svcs ? ofSvcs(hl.svcs) : ['boolean', !hl];
			map.setFilter('st-label', mineSt);
			map.setLayoutProperty('st-label', 'text-field', ['get', hl ? 'nm' : 'name']);
			map.setLayerZoomRange('st-label', hl ? 0 : 13, 24);
		}

		if (map.getLayer('rr-st-label')) {
			map.setFilter('rr-st-label', hl && !hl.svcs ? ['in', ['get', 'id'], ['literal', hl.sts.map(String)]] : ['boolean', !hl]);
			map.setLayerZoomRange('rr-st-label', hl ? 0 : 12, 24);
		}

		// the ridden overlays: a ridden stretch of another line dims with the rest
		for (const layer of ['rr-on', 'rr-ferry-on', 'seg-on']) map.setPaintProperty(layer, 'line-opacity', hl ? ['case', on, ['case', lit, 1, DIM], 0] : ['case', on, 1, 0]);

		if (!hl) return;

		for (const id of hl.segs) map.setFeatureState({ source: RR_SEG_IDS.has(id) ? 'rr' : 'seg', id }, { hl: true });

		for (const id of hl.sts) {
			if (RR_ST_IDS.has(String(id))) { map.setFeatureState({ source: 'rr-st', id }, { hl: true }); continue; }

			map.setFeatureState({ source: 'st', id: Number(id) }, { hl: true });
			map.setFeatureState({ source: 'link', id: Number(id) }, { hl: true });
		}
	}

	/**
	 * Pick a line (its segments and stations) to see its whole route: it is drawn
	 * bright, everything else dims, and the map jumps to fit it. null clears it.
	 */
	function highlight(segs: string[] | null, sts: (number | string)[] = [], svcs?: string[]) {
		if (loaded && hl) {
			for (const id of hl.segs) map.setFeatureState({ source: RR_SEG_IDS.has(id) ? 'rr' : 'seg', id }, { hl: false });

			for (const id of hl.sts) {
				if (RR_ST_IDS.has(String(id))) { map.setFeatureState({ source: 'rr-st', id }, { hl: false }); continue; }

				map.setFeatureState({ source: 'st', id: Number(id) }, { hl: false });
				map.setFeatureState({ source: 'link', id: Number(id) }, { hl: false });
			}
		}

		hl = segs && { segs, sts, svcs };

		if (!loaded) return;
		paintHl();

		if (!segs) return;

		// the whole route in view, at once (the site does not move: no flight there)
		const pts = segs.flatMap((id) => (RR_SEG_IDS.has(id) ? RR_SEGS.find((sg) => sg.id === id)!.p : (LINES[id] ?? [])).flatMap((pc) => pc.c));

		if (!pts.length) return;
		const lons = pts.map((c) => c[0]), lats = pts.map((c) => c[1]);
		map.fitBounds([Math.min(...lons), Math.min(...lats), Math.max(...lons), Math.max(...lats)], { padding: 40, duration: 0 });
	}

	return { show, preview, highlight, resize: () => map.resize() };
}
