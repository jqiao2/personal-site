// What the map is given.
//
// The projection and framing that used to live here are MapLibre's now (see
// src/components/RestaurantMap.astro and src/lib/map-style.ts) — it does
// fitBounds natively, and doing it by hand alongside it would have been two
// answers to one question. What survives is the shape of a point and the
// reasoning about what goes on one, because that is a decision about this
// section rather than about a renderer.
//
// ON THE TO-TRY MAP THE PIN CARRIES THE TRIP ANSWER, and only that. It used to carry the return
// verdict across three color bands, which asked the map to hold a six-rung
// ladder at 26px — and the verdict is the wrong question for a map anyway: it
// answers "would I come back", which needs the visit to have happened, and
// half the pins here are places nobody has been to yet. "Would I go out of my
// way for this" is the question you ask while looking at a map, every pin can
// answer it, and it has two states, which is what a mark this size can hold.
// Filled means worth the trip; blank means not. Stars, hearts and the verdict
// stay behind on the list and the entry, where there is room to read them.
//
// NOTHING IS CLUSTERED. A screen-space cluster used to collapse pins closer
// than 34px into a disc, which at neighborhood zoom meant most of the New
// York map was discs rather than places — the count is the one thing you
// already know from the caption, and it hid the individual places that are the
// content. Overlapping pins are the accepted cost: a pin under another pin is
// still one hover away, and zooming in separates them.
//
// WHAT HAPPENS ON FIRST LOAD is settled here rather than in the component that
// obeys it: the map frames the city holding the most of the collection, never
// the bounds of everything. Four fifths of these pins are one dense New York
// cluster and the rest are scattered across Mexico City, Austin, LA and Tokyo,
// so fit-to-bounds is a world map with five specks on it — and defaulting to
// New York would silently hide a fifth of the collection instead.
//
// THAT FRAME IS NOT A FILTER. A city panel beside the map used to narrow the
// pins to one city at a time, which made the map show less than the list it
// was a view of. Every placed point goes on now and the camera decides what
// is legible: the opening frame is the densest city, the caption names it, and
// Tokyo is a drag away rather than a click on a list. `city` survives on the
// point because the framing still counts by it.

export interface MapPoint {
	id: number;
	name: string;
	lat: number;
	lng: number;
	/** Null for a place on the to-try list. Read on the popup, not on the pin. */
	verdict: number | null;
	/** A place you've been, or one you mean to go to. */
	visited: boolean;
	/** Worth going out of your way for. What the pin says on the to-try map. */
	trip: boolean;
	price: string | null;
	cuisine: string;
	/** The city, matched exactly by the switcher and by the framing. */
	city: string;
	/** "Sunset Park, Brooklyn" — what the popup shows. */
	where: string;
	/** Average stars. What the pin says on /restaurants/places. */
	rating: number | null;
	visits: number;
	hearted: boolean;
}

// ON /restaurants/places THE PIN CARRIES THE STARS instead. Every place there
// has been visited, so every pin can answer "how good was it", and the
// average rating reads as heat: pale straw at half a star, through ochre and
// the section's terracotta, to near-black oxblood at five. The ramp is not
// linear in stars on purpose. Four fifths of the rated places sit between 3
// and 5, so most of the ramp's color change is spent there, where the
// collection actually needs telling apart; below 2 it is all "not good" and
// gets one short stretch of yellow. A place with no rating stays paper.
// The to-try map keeps the trip answer: nothing on it has a rating to show.

/** Rating → ink, as [stars, hex] stops. Interpolated in between. */
export const RATING_HEAT: readonly (readonly [number, string])[] = [
	[0.5, '#f1dc8e'],
	[2, '#e9b44c'],
	[3, '#dd8433'],
	[3.75, '#c2532a'],
	[4.5, '#8e2a1c'],
	[5, '#4f140e'],
];

/** The paper a pin is left as when there is nothing to ink it with. */
export const UNRATED_INK = '#fdf7e8';

function hexToRgb(hex: string): [number, number, number] {
	const n = parseInt(hex.slice(1), 16);

	return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

/** The pin fill for an average star rating; paper when there is none. */
export function ratingInk(rating: number | null | undefined): string {
	if (rating == null || !Number.isFinite(rating) || rating <= 0) return UNRATED_INK;

	const first = RATING_HEAT[0];
	const last = RATING_HEAT[RATING_HEAT.length - 1];

	if (rating <= first[0]) return first[1];
	if (rating >= last[0]) return last[1];

	for (let i = 1; i < RATING_HEAT.length; i++) {
		const [hi, hiHex] = RATING_HEAT[i];

		if (rating > hi) continue;

		const [lo, loHex] = RATING_HEAT[i - 1];
		const t = (rating - lo) / (hi - lo);
		const a = hexToRgb(loHex);
		const b = hexToRgb(hiHex);
		const mix = a.map((v, k) => Math.round(v + (b[k] - v) * t));

		return `#${mix.map((v) => v.toString(16).padStart(2, '0')).join('')}`;
	}

	return last[1];
}

/** The legend's bar: the same stops as a CSS gradient, left = ½★, right = 5★. */
export function ratingGradient(): string {
	const first = RATING_HEAT[0][0];
	const span = RATING_HEAT[RATING_HEAT.length - 1][0] - first;
	const stops = RATING_HEAT.map(([r, hex]) => `${hex} ${(((r - first) / span) * 100).toFixed(1)}%`);

	return `linear-gradient(to right, ${stops.join(', ')})`;
}

/**
 * The heart cut into a hearted place's pin head: paper on a dark fill, ink on
 * a pale one, so it reads the same against every point of the ramp.
 */
export function heartInk(fill: string, ink: string): string {
	const [r, g, b] = hexToRgb(fill);
	const lum = (0.2126 * r + 0.7152 * g + 0.0722 * b) / 255;

	return lum < 0.55 ? UNRATED_INK : ink;
}
