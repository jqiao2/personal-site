// Types for the auto-generated regional-rail.js (scripts/generate-regional-rail.mjs).

/** A PATH, NJ Transit, Metro-North or LIRR line; `id` is its short code ("NEC"). */
export type RegionalLine = { id: string; railroad: string; name: string; color: string };

/** A station, id "<railroad>:<GTFS stop id>" ("li:12"). */
export type RegionalStation = { id: string; name: string; c: [number, number] };

/**
 * Track between two neighboring stations of one line, id "<line>|<a>|<b>".
 * `p`: its pieces, each [lon, lat][] with `o`, its slot among the lines sharing it.
 */
export type RegionalSegment = { id: string; l: string; a: string; b: string; mi: number; p: { o: number; c: [number, number][] }[] };

export const RR_LINES: RegionalLine[];

export const RR_STATIONS: RegionalStation[];

export const RR_SEGS: RegionalSegment[];
