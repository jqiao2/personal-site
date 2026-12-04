// The flight poster crop tool's link to the PC that holds the posters.
//
//   node --env-file=.env scripts/flight-poster-crops.mjs upload <poster-crawler/data> [--force]
//   node --env-file=.env scripts/flight-poster-crops.mjs export <crops.json>
//
// upload: for every real (not generated) poster in the crawler's manifest.json, put a 1600 px
// preview and a 300 px thumbnail in R2 (flight-poster/src/, flight-poster/thumb/)
// and a row in flight_poster_crops, so /projects/flight-poster/crop can show
// it. Saved crops are never touched. Posters already uploaded are skipped
// unless --force (use it after a source image was replaced). Posters whose
// image is no longer there are removed from the tool, with their R2 images.
// Safe to rerun.
//
// export: write every poster's frame as {"<manifest id>": {x, y, w, h, clip,
// cropped_at}} for jqiao2/flight-poster tools/pack_library.py --crops: the saved
// crop, or for an unsaved poster the whole poster (the editor's default). clip
// is the scan border's inside; the packer pads everything outside it white.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DeleteObjectsCommand, ListObjectsV2Command, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { createClient } from '@supabase/supabase-js';
import sharp from 'sharp';
import { detectTrim } from './poster-trim.mjs';

const env = (name) => {
	const v = process.env[name];

	if (!v) throw new Error(`${name} is not set (run with --env-file=.env)`);

	return v;
};

const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'), { auth: { persistSession: false } });

const TABLE = 'flight_poster_crops';

const PREVIEW_EDGE = 1600;

const THUMB_WIDTH = 300;

// Same guard as src/lib/r2.ts: stop well short of R2's 10 GiB free tier.
const SOFT_CAP_BYTES = 8 * 1024 ** 3;

/** Same as slugify() in tools/posterlib.py: the .bin's name, and here the R2 key. */
const slugify = (s) =>
	s
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '');

/** Every row, paged past PostgREST's 1000-row cap. */
async function allRows(columns, filter = (q) => q) {
	const out = [];

	for (let from = 0; ; from += 1000) {
		const { data, error } = await filter(db.from(TABLE).select(columns))
			.order('id')
			.range(from, from + 999);

		if (error) throw new Error(error.message);

		out.push(...data);

		if (data.length < 1000) return out;
	}
}

/** The city each airport's posters go under, as tools/pack_all (now pack_library.py) names it. */
function cityNames(manifest) {
	const groups = new Map();

	for (const e of manifest) {
		const a = e.airport.iata.toUpperCase();

		if (!groups.has(a)) groups.set(a, []);

		groups.get(a).push(e);
	}

	const names = new Map();

	for (const [a, es] of groups) {
		const withCity = es.find((e) => e.airport.city);

		const name = withCity
			? withCity.airport.city.replace(/\s*\(.*?\)/g, '').split('/')[0].trim()
			: es[0].title;

		names.set(a, name);
	}

	return names;
}

async function upload(dataDir, force) {
	const r2 = new S3Client({
		region: 'auto',
		endpoint: `https://${env('R2_ACCOUNT_ID')}.r2.cloudflarestorage.com`,
		credentials: { accessKeyId: env('R2_ACCESS_KEY_ID'), secretAccessKey: env('R2_SECRET_ACCESS_KEY') },
	});

	const bucket = env('R2_BUCKET');

	let total = 0;
	let token;

	do {
		const page = await r2.send(new ListObjectsV2Command({ Bucket: bucket, ContinuationToken: token }));

		for (const o of page.Contents ?? []) total += o.Size ?? 0;

		token = page.IsTruncated ? page.NextContinuationToken : undefined;
	} while (token);

	console.log(`R2 bucket holds ${(total / 1024 ** 3).toFixed(2)} GiB`);

	if (total >= SOFT_CAP_BYTES) throw new Error('R2 bucket is at the 8 GiB soft cap; not uploading');

	const manifest = JSON.parse(await readFile(path.join(dataDir, 'manifest.json'), 'utf8'));
	const names = cityNames(manifest);
	const have = new Map((await allRows('id, width, height')).map((r) => [r.id, r]));

	let uploaded = 0;
	let skipped = 0;
	let missing = 0;
	let trimmed = 0;
	let bytes = 0;
	const meta = [];
	// Generated posters are drawn at the frame's shape already: nothing to crop.
	const queue = manifest.filter((e) => e.source !== 'drawn');
	const posterCount = queue.length;

	async function one(e) {
		const iata = e.airport.iata.toUpperCase();
		const key = slugify(e.id);

		const row = {
			id: e.id,
			source: e.source,
			title: e.title ?? '',
			city: names.get(iata) ?? '',
			iata,
			image_path: `flight-poster/src/${key}.jpg`,
		};

		const old = have.get(e.id);

		let input;

		try {
			input = await readFile(path.join(dataDir, e.file));
		} catch {
			missing++;
			console.warn(`missing image: ${e.id} (${e.file})`);

			return;
		}

		// The scan border, found on every run so a better detector reaches old rows.
		row.trim = await detectTrim(input);

		if (row.trim) trimmed++;

		if (old && !force) {
			meta.push({ ...row, width: old.width, height: old.height });
			skipped++;

			return;
		}

		// rotate() applies EXIF orientation, as posterlib.fit_image's exif_transpose does.
		const base = sharp(input, { limitInputPixels: false }).rotate();

		const preview = await base
			.clone()
			.resize(PREVIEW_EDGE, PREVIEW_EDGE, { fit: 'inside', withoutEnlargement: true })
			.jpeg({ quality: 80, mozjpeg: true })
			.toBuffer({ resolveWithObject: true });

		const thumb = await base.clone().resize(THUMB_WIDTH).jpeg({ quality: 72, mozjpeg: true }).toBuffer();

		for (const [k, body] of [
			[row.image_path, preview.data],
			[`flight-poster/thumb/${key}.jpg`, thumb],
		]) {
			await r2.send(
				new PutObjectCommand({
					Bucket: bucket,
					Key: k,
					Body: body,
					ContentType: 'image/jpeg',
					CacheControl: 'public, max-age=86400',
				}),
			);
			bytes += body.length;
		}

		meta.push({ ...row, width: preview.info.width, height: preview.info.height });
		uploaded++;

		if (uploaded % 50 === 0) console.log(`uploaded ${uploaded}…`);
	}

	await Promise.all(
		Array.from({ length: 6 }, async () => {
			for (let e = queue.shift(); e; e = queue.shift()) {
				try {
					await one(e);
				} catch (err) {
					missing++;
					console.warn(`failed: ${e.id}: ${err.message}`);
				}
			}
		}),
	);

	// Upsert writes only the columns given, so saved crops survive.
	for (let i = 0; i < meta.length; i += 500) {
		const { error } = await db.from(TABLE).upsert(meta.slice(i, i + 500), { onConflict: 'id' });

		if (error) throw new Error(error.message);
	}

	// A poster whose image is gone (deleted, deduped, or generated) leaves the
	// tool: its row, saved crop included, and both its images.
	const keep = new Set(meta.map((m) => m.id));
	const gone = [...have.keys()].filter((id) => !keep.has(id));

	// A wrong data folder would look like every image vanished: don't let it wipe the crops.
	if (gone.length > 0 && meta.length < posterCount / 2) {
		throw new Error(`only ${meta.length} of ${posterCount} images found; not removing ${gone.length} posters`);
	}

	for (let i = 0; i < gone.length; i += 500) {
		const ids = gone.slice(i, i + 500);
		const keys = ids.flatMap((id) => [`flight-poster/src/${slugify(id)}.jpg`, `flight-poster/thumb/${slugify(id)}.jpg`]);

		await r2.send(
			new DeleteObjectsCommand({ Bucket: bucket, Delete: { Objects: keys.map((Key) => ({ Key })), Quiet: true } }),
		);

		const { error } = await db.from(TABLE).delete().in('id', ids);

		if (error) throw new Error(error.message);
	}

	console.log(
		`uploaded ${uploaded} (${(bytes / 1024 ** 2).toFixed(0)} MB), already there ${skipped}, failed or missing ${missing}; ` +
			`${meta.length} rows up to date (${trimmed} with a scan border), ${gone.length} removed`,
	);
}

/** The editor's default for an unsaved poster: the whole poster (inside its scan border), centered, padded white. */
function wholePoster(row) {
	const t = row.trim ?? { x: 0, y: 0, w: 1, h: 1 };
	const bw = t.w * row.width;
	const bh = t.h * row.height;
	const cw = Math.max(bw, (bh * 3) / 4);
	const ch = (cw * 4) / 3;
	const x = t.x * row.width + (bw - cw) / 2;
	const y = t.y * row.height + (bh - ch) / 2;
	const r = (n) => Math.round(n * 1e5) / 1e5;

	return { x: r(x / row.width), y: r(y / row.height), w: r(cw / row.width), h: r(ch / row.height) };
}

async function exportCrops(out) {
	const rows = await allRows('id, width, height, crop, trim, cropped_at');
	const crops = {};

	for (const r of rows) {
		// A saved crop keeps the clip it was saved with; one saved before trims existed gets the trim.
		const base = r.crop ?? { ...wholePoster(r), auto: true };
		const clip = r.crop && r.crop.clip !== undefined ? r.crop.clip : r.trim;

		crops[r.id] = { ...base, clip, cropped_at: r.cropped_at };
	}

	await writeFile(out, `${JSON.stringify(crops, null, 1)}\n`);
	console.log(`wrote ${rows.length} crops (${rows.filter((r) => r.crop).length} saved, the rest whole poster) to ${out}`);
}

const [cmd, arg, ...rest] = process.argv.slice(2);

if (cmd === 'upload' && arg) await upload(arg, rest.includes('--force'));
else if (cmd === 'export' && arg) await exportCrops(arg);
else {
	console.error('usage: flight-poster-crops.mjs upload <poster-crawler/data> [--force] | export <crops.json>');
	process.exit(2);
}
