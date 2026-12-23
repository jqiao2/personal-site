import type { APIRoute } from 'astro';
import { fillArea } from '../../../../lib/area-fill';
import { requireOwner } from '../../../../lib/auth';
import { apiError, json } from '../../../../lib/http';

export const prerender = false;

// POST /api/restaurants/gazetteer/fill  { lat, lng, force? }  (owner only)
//
// Loads the places around a point into the gazetteer: Overture and
// OpenStreetMap, read for the surrounding blocks and stored. What makes the
// composer and the photo inbox work somewhere that was never imported whole.
// See src/lib/area-fill.ts.
//
// Owner-gated because it writes, and because it spends other people's
// bandwidth (Overture's bucket, a volunteer Overpass instance) under this
// site's name.
export const POST: APIRoute = async ({ request, cookies }) => {
	if (!(await requireOwner(cookies))) return apiError('unauthorized', 401);

	let body: { lat?: unknown; lng?: unknown; force?: unknown };

	try {
		body = await request.json();
	} catch {
		return apiError('expected JSON', 400);
	}

	const lat = Number(body.lat);
	const lng = Number(body.lng);

	if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) {
		return apiError('lat and lng are required', 400);
	}

	try {
		return json(await fillArea({ lat, lng }, { force: body.force === true }));
	} catch (e) {
		return apiError(e instanceof Error ? e.message : 'could not load places', 502);
	}
};
