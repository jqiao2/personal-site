// Hand-written types for the auto-generated subway-data.js. The generator
// (scripts/generate-subway-data.mjs) only rewrites the .js, so this file stays put.
// Without it TypeScript infers the shapes from the literals, which loses the
// station-id → object indexing the map page does and hides real mistakes in noise.

/** The schematic canvas the coordinates are laid out in (north up, not geographic). */
export declare const CANVAS: { W: number; H: number };

/** One service (1, 2, 3, A, C, E, … SIR) and the trunk line it shares a color with. */
export interface SubwayService {
	svc: string;
	trunk: string;
	color: string;
}

export declare const SERVICES: SubwayService[];

/** One station complex, at its schematic position, with the services that stop there. */
export interface SubwayStation {
	id: number;
	name: string;
	x: number;
	y: number;
	svcs: string[];
}

export declare const STATIONS: SubwayStation[];

/**
 * One service's track between two adjacent stations. `pts` is the polyline in
 * canvas coordinates (the schematic it was read from). `o` is the old per-segment
 * offset index, unused since the Map view took over.
 */
export interface SubwaySegment {
	id: string;
	svc: string;
	o: number;
	color: string;
	a: number;
	b: number;
	pts: number[][];
}

export declare const SEGMENTS: SubwaySegment[];
