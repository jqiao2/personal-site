// Saves one poster's framing from /projects/flight-poster/crop.
// POST {id, crop: {x, y, w, h} | null} — null clears it back to "not done".
import type { APIRoute } from 'astro';
import { z } from 'astro/zod';
import { requireOwner } from '../../../lib/auth';
import { crop, saveCrop } from '../../../lib/flight-poster-crops';
import { apiError, json } from '../../../lib/http';

export const prerender = false;

const body = z.object({ id: z.string().min(1).max(200), crop: crop.nullable() });

export const POST: APIRoute = async ({ request, cookies }) => {
	if (!(await requireOwner(cookies))) return apiError('unauthorized', 401);

	const parsed = body.safeParse(await request.json().catch(() => null));

	if (!parsed.success) return apiError('expected {id, crop}');

	try {
		const saved = await saveCrop(parsed.data.id, parsed.data.crop);

		if (!saved) return apiError('unknown poster', 404);

		return json(saved, 200, { 'cache-control': 'no-store' });
	} catch (e) {
		return apiError(e instanceof Error ? e.message : 'save failed', 400);
	}
};
