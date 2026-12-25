// The map on /projects/nyc-posters. Everything it draws is ours: neighborhoods
// from src/data/nyc-posters.json, and land, parks and streets from
// public/data/nyc-posters-base.json (both written by scripts/nyc-posters/build.py).
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
// See RestaurantMap.astro: the worker has to go through Vite's worker build.
import maplibreWorkerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import hoods from '../data/nyc-posters.json';

maplibregl.setWorkerUrl(maplibreWorkerUrl);

// The posters' own paper, harbor and brick.
const LIGHT = {
	water: '#b4d0cc',
	land: '#f3e8d0',
	park: '#dbe0bb',
	major: '#dccba4',
	street: '#f0cfae',
	hood: '#e3b48f',
	line: '#fbf3e0',
	active: '#b8432f',
	label: '#3a241a',
	halo: '#f3e8d0',
	activeLabel: '#fff6e2',
};

const DARK: typeof LIGHT = {
	water: '#121b22',
	land: '#28241e',
	park: '#2a3024',
	major: '#3d372d',
	street: '#7a5441',
	hood: '#5c3b2b',
	line: '#1a1511',
	active: '#d9694a',
	label: '#eadcc4',
	halo: '#2b1f18',
	activeLabel: '#fff6e2',
};

const FONT = ['Georgia'];

// Turned so Manhattan's avenues run straight up the page.
const BEARING = 29;

const host = document.querySelector<HTMLElement>('[data-map]');

const link = document.querySelector<HTMLAnchorElement>('[data-link]');

const poster = document.querySelector<HTMLImageElement>('[data-poster]');

const hint = document.querySelector<HTMLElement>('[data-hint]');

const buttons = new Map(
	[...document.querySelectorAll<HTMLButtonElement>('button[data-slug]')].map((b) => [b.dataset.slug, b]),
);

const src = (slug: string) => `/nyc-posters/${slug}.webp`;

if (host && link && poster && hint) {
	const c = matchMedia('(prefers-color-scheme: dark)').matches ? DARK : LIGHT;

	const touch = matchMedia('(hover: none)').matches;

	const kind = (k: string): maplibregl.FilterSpecification => ['==', ['get', 'kind'], k];

	const text: maplibregl.SymbolLayerSpecification['layout'] = {
		'text-field': ['get', 'name'],
		'text-font': FONT,
		'text-size': ['interpolate', ['linear'], ['zoom'], 10, 10, 14, 15],
		'text-max-width': 6,
		'text-line-height': 1.05,
	};

	const map = new maplibregl.Map({
		container: host,
		bearing: BEARING,
		center: [-73.97, 40.782],
		zoom: 11,
		minZoom: 9,
		maxZoom: 16,
		maxBounds: [
			[-74.32, 40.48],
			[-73.68, 40.94],
		],
		attributionControl: false,
		dragRotate: false,
		pitchWithRotate: false,
		touchPitch: false,
		fadeDuration: 0,
		// One finger scrolls the page on a phone, two move the map.
		cooperativeGestures: touch,
		style: {
			version: 8,
			sources: {
				base: { type: 'geojson', data: '/data/nyc-posters-base.json' },
				hoods: {
					type: 'geojson',
					promoteId: 'slug',
					data: {
						type: 'FeatureCollection',
						features: hoods.features.map((f) => ({
							type: 'Feature',
							geometry: { type: 'MultiPolygon', coordinates: f.geometry.coordinates },
							properties: f.properties,
						})),
					},
				},
				labels: {
					type: 'geojson',
					data: {
						type: 'FeatureCollection',
						features: hoods.features.map(({ properties: { slug, name, label, km2 } }) => ({
							type: 'Feature',
							geometry: { type: 'Point', coordinates: label },
							properties: { slug, name, km2 },
						})),
					},
				},
			},
			layers: [
				// Off the edge of the data reads as land, not open sea.
				{ id: 'ground', type: 'background', paint: { 'background-color': c.land } },
				{ id: 'water', type: 'fill', source: 'base', filter: kind('water'), paint: { 'fill-color': c.water } },
				{ id: 'land', type: 'fill', source: 'base', filter: kind('land'), paint: { 'fill-color': c.land } },
				{ id: 'park', type: 'fill', source: 'base', filter: kind('park'), paint: { 'fill-color': c.park } },
				{
					id: 'major',
					type: 'line',
					source: 'base',
					filter: kind('major'),
					paint: {
						'line-color': c.major,
						'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 10, 0.5, 16, 6],
					},
				},
				{
					id: 'hoods',
					type: 'fill',
					source: 'hoods',
					paint: {
						'fill-color': ['case', ['boolean', ['feature-state', 'active'], false], c.active, c.hood],
					},
				},
				{
					// Side streets, which the data only has around the posters.
					id: 'minor',
					type: 'line',
					source: 'base',
					filter: kind('minor'),
					minzoom: 12.5,
					paint: {
						'line-color': c.street,
						'line-opacity': 0.6,
						'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12.5, 0.4, 16, 3],
					},
				},
				{
					// The avenues again, over the fill that just covered them.
					id: 'major-over',
					type: 'line',
					source: 'base',
					filter: kind('major'),
					minzoom: 12.5,
					paint: {
						'line-color': c.street,
						'line-width': ['interpolate', ['exponential', 1.5], ['zoom'], 12.5, 0.8, 16, 6],
					},
				},
				{
					id: 'edges',
					type: 'line',
					source: 'hoods',
					layout: { 'line-join': 'round' },
					paint: {
						'line-color': c.line,
						'line-width': ['interpolate', ['linear'], ['zoom'], 10, 0.8, 14, 2.5],
					},
				},
				{
					id: 'labels',
					type: 'symbol',
					source: 'labels',
					// Where names collide the bigger neighborhood keeps its own.
					layout: { ...text, 'text-padding': 1, 'symbol-sort-key': ['-', ['get', 'km2']] },
					paint: { 'text-color': c.label, 'text-halo-color': c.hood, 'text-halo-width': 1 },
				},
				{
					id: 'active-label',
					type: 'symbol',
					source: 'labels',
					filter: ['==', ['get', 'slug'], ''],
					layout: { ...text, 'text-allow-overlap': true },
					paint: { 'text-color': c.activeLabel, 'text-halo-color': c.active, 'text-halo-width': 2 },
				},
			],
		},
	});

	map.touchZoomRotate.disableRotation();
	map.keyboard.disableRotation();
	map.addControl(new maplibregl.NavigationControl({ showCompass: false }), 'top-right');
	map.addControl(
		new maplibregl.AttributionControl({
			compact: true,
			customAttribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> · Pediacities',
		}),
		'bottom-right',
	);

	map.on('error', (e) => console.warn('map:', e.error?.message ?? 'request failed'));

	// Fills the map with the neighborhoods `wanted`. Not fitBounds: that frames a
	// north-up box, which leaves wide margins once the map is turned.
	const frame = (wanted: (p: { slug: string; borough: string }) => boolean, maxZoom = 13) => {
		const cos = Math.cos((BEARING * Math.PI) / 180);

		const sin = Math.sin((BEARING * Math.PI) / 180);

		let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];

		for (const { geometry, properties } of hoods.features) {
			if (!wanted(properties)) continue;

			for (const [outline] of geometry.coordinates) {
				for (const [lng, lat] of outline) {
					const m = maplibregl.MercatorCoordinate.fromLngLat([lng, lat]);

					const x = m.x * cos + m.y * sin;

					const y = m.y * cos - m.x * sin;
					left = Math.min(left, x);
					right = Math.max(right, x);
					top = Math.min(top, y);
					bottom = Math.max(bottom, y);
				}
			}
		}

		const x = (left + right) / 2;

		// The world is 512px wide at zoom 0. The margins clear the borough buttons.
		const scale = Math.min((host.clientWidth - 32) / (right - left), (host.clientHeight - 96) / (bottom - top)) / 512;

		const zoom = Math.min(Math.log2(scale), maxZoom);

		// On a phone the poster covers the top right, so keep to the bottom instead.
		const y = innerWidth > 720 ? (top + bottom) / 2 : bottom - (host.clientHeight / 2 - 48) / (512 * 2 ** zoom);

		map.jumpTo({
			center: new maplibregl.MercatorCoordinate(x * cos - y * sin, x * sin + y * cos).toLngLat(),
			zoom,
		});
	};

	let active = '';

	const show = (slug: string) => {
		if (slug === active) return;

		if (active) map.setFeatureState({ source: 'hoods', id: active }, { active: false });
		buttons.get(active)?.removeAttribute('aria-current');
		active = slug;
		map.setFeatureState({ source: 'hoods', id: slug }, { active: true });
		map.setFilter('labels', ['!=', ['get', 'slug'], slug]);
		map.setFilter('active-label', ['==', ['get', 'slug'], slug]);

		const button = buttons.get(slug);
		button?.setAttribute('aria-current', 'true');
		poster.src = link.href = src(slug);
		poster.alt = `${button?.textContent?.trim()} poster`;
		link.hidden = false;
		hint.hidden = true;
	};

	const slugAt = (e: maplibregl.MapLayerMouseEvent) => String(e.features?.[0]?.properties?.slug);

	// Clicking a name can scroll the map into view, which slides something else
	// under a mouse that hasn't moved. Ignore hovers until it does.
	let parked: { x: number; y: number } | null = null;

	const moved = (e: MouseEvent) => {
		if (parked && Math.hypot(e.clientX - parked.x, e.clientY - parked.y) < 4) return false;
		parked = null;

		return true;
	};

	map.on('load', () => {
		map.on('mousemove', 'hoods', (e) => moved(e.originalEvent) && show(slugAt(e)));
		map.on('click', 'hoods', (e) => show(slugAt(e)));

		for (const [slug, button] of buttons) {
			if (!slug) continue;
			button.addEventListener('pointermove', (e) => e.pointerType === 'mouse' && moved(e) && show(slug));
			button.addEventListener('focus', () => show(slug));
			button.addEventListener('click', (e) => {
				parked = { x: e.clientX, y: e.clientY };
				show(slug);
				frame((p) => p.slug === slug, 13.5);
				host.scrollIntoView({ block: 'nearest' });
			});
		}

		// Have the posters in hand before they're asked for, so a hover is instant.
		if (!touch) for (const slug of buttons.keys()) if (slug) new Image().src = src(slug);
	});

	// Every poster at once is too small to pick out a Koreatown, so each borough
	// has a button that fills the map with it.
	for (const button of document.querySelectorAll<HTMLButtonElement>('button[data-borough]')) {
		button.addEventListener('click', () => frame((p) => !button.dataset.borough || p.borough === button.dataset.borough));
	}

	frame(() => true);
}
