// Types for the auto-generated regional-rail.js (scripts/generate-regional-rail.mjs).

/**
 * A PATH, NJ Transit, Metro-North or LIRR line, or a ferry route (`ferry`);
 * `id` is its short code ("NEC", "FY-ER").
 */
export type RegionalLine = { id: string; railroad: string; name: string; color: string; ferry?: true };

/** A station or ferry landing, id "<railroad>:<GTFS stop id>" ("li:12", "fy:87"). */
export type RegionalStation = { id: string; name: string; c: [number, number] };

/**
 * Track between two neighboring stations of one line, id "<line>|<a>|<b>".
 * `p`: its pieces, each [lon, lat][] with `o`, its slot among the lines sharing it.
 * `d`: a one-way line's direction over it (1: a to b only, -1: b to a only).
 */
export type RegionalSegment = { id: string; l: string; a: string; b: string; d?: 1 | -1; mi: number; p: { o: number; c: [number, number][] }[] };

export const RR_LINES: RegionalLine[];

export const RR_STATIONS: RegionalStation[];

export const RR_SEGS: RegionalSegment[];
