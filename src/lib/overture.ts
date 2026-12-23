// Overture Maps' places, read straight off the public bucket for one box.
//
// WHY THIS CAN RUN IN A REQUEST. The places theme is 16 parquet files of about
// 700 MB each, and that sounds like something only a batch job could touch. But
// each file is cut into ~500 row groups of ~11k places, every row group carries
// min/max statistics on `bbox`, and the rows are sorted spatially. So the answer
// for a town is one footer per file (fetched in parallel, a few seconds) and then
// usually one or two row groups of a megabyte or so, read with HTTP range
// requests. A box around Cape May comes back in about four seconds, end to end.
//
// hyparquet does the reading because it is plain JavaScript: it runs in a
// Vercel function, where DuckDB's native module would not fit, and in the
// importer under plain node. The `s3://` path is not used, for the reason the
// importer gives: the public HTTPS endpoint wants no credentials.
//
// Overture is CDLA-Permissive 2.0, so the rows may be stored. See
// supabase/migrations/0032_place_sources.sql for why that is the bar.
import { asyncBufferFromUrl, parquetMetadataAsync, parquetReadObjects, type FileMetaData } from 'hyparquet';
import { compressors } from 'hyparquet-compressors';
import { normalize, type Box } from './place-match';

const BUCKET = 'https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/';

export { bboxAround, type Box } from './place-match';

/** A row in the shape `place_sources` stores. */
export interface SourceRow {
	source: 'overture' | 'osm';
	source_id: string;
	name: string;
	name_norm: string;
	lat: number;
	lng: number;
	address: string | null;
	locality: string | null;
	city: string | null;
	region: string | null;
	country: string | null;
	cuisines: string[];
	phone: string | null;
	website: string | null;
}

async function list(query: string): Promise<string> {
	const res = await fetch(`${BUCKET}?list-type=2&${query}`);

	if (!res.ok) throw new Error(`Overture bucket answered ${res.status}`);

	return res.text();
}

/** The newest release, from the bucket's own listing. */
async function latestRelease(): Promise<string> {
	const xml = await list('prefix=release/&delimiter=/');
	const releases = [...xml.matchAll(/<Prefix>release\/([^</]+)\/<\/Prefix>/g)].map((m) => m[1]);

	if (releases.length === 0) throw new Error('could not list Overture releases');

	return releases.sort().at(-1)!;
}

interface PlaceFile {
	file: Awaited<ReturnType<typeof asyncBufferFromUrl>>;
	meta: FileMetaData;
}

/**
 * The release's files with their footers read, kept for the life of the
 * process: a warm function, or an importer reading several boxes, pays for the
 * footers once. Keyed by release so a new one is picked up on the next cold start.
 */
let cached: { release: string; files: Promise<PlaceFile[]> } | null = null;

async function placeFiles(): Promise<PlaceFile[]> {
	const release = await latestRelease();

	if (cached?.release === release) return cached.files;

	const files = (async () => {
		const xml = await list(`prefix=${encodeURIComponent(`release/${release}/theme=places/type=place/`)}`);

		const keys = xml
			.matchAll(/<Key>([^<]+)<\/Key>/g)
			.map((m) => m[1])
			.filter((k) => k.endsWith('.parquet'))
			.toArray();

		return Promise.all(
			keys.map(async (key) => {
				const file = await asyncBufferFromUrl({ url: BUCKET + key });

				return { file, meta: await parquetMetadataAsync(file) };
			}),
		);
	})();

	cached = { release, files };
	// A failed listing must not be remembered as the answer.
	files.catch(() => {
		if (cached?.files === files) cached = null;
	});

	return files;
}

interface Stats {
	min?: unknown;
	max?: unknown;
}

function stat(meta: FileMetaData, group: number, column: string): { min: number; max: number } | null {
	const col = meta.row_groups[group].columns.find((c) => c.meta_data?.path_in_schema.join('.') === column);
	// SAFETY: parquet column statistics carry `min`/`max` (or neither); only
	// those two are read, and both are checked for null below.
	const s = col?.meta_data?.statistics as Stats | undefined;

	if (s?.min == null || s.max == null) return null;

	return { min: Number(s.min), max: Number(s.max) };
}

interface OvertureRow {
	id: string;
	names: { primary?: string | null } | null;
	bbox: { xmin: number; ymin: number };
	taxonomy: { primary?: string | null; hierarchy?: string[] | null } | null;
	addresses: { freeform?: string | null; locality?: string | null; region?: string | null; country?: string | null }[] | null;
	operating_status: string | null;
	websites: string[] | null;
	phones: string[] | null;
}

/** "mexican_restaurant" → "Mexican restaurant". */
function category(raw: string | null | undefined): string | null {
	if (!raw) return null;
	const v = raw.replace(/_/g, ' ').trim();

	return v ? v[0].toUpperCase() + v.slice(1) : null;
}

/** "US-NJ" → "NJ": Overture prefixes the country onto the region. */
function region(raw: string | null | undefined): string | null {
	if (!raw) return null;

	return raw.replace(/^[A-Z]{2}-/, '') || null;
}

/** Run at most `n` of these at once. */
async function pool<T>(jobs: (() => Promise<T>)[], n: number): Promise<T[]> {
	const out: T[] = [];
	let next = 0;

	await Promise.all(
		Array.from({ length: Math.min(n, jobs.length) }, async () => {
			while (next < jobs.length) {
				const i = next++;
				out[i] = await jobs[i]();
			}
		}),
	);

	return out;
}

/**
 * Every open place to eat or drink inside `box`.
 *
 * The filter is the taxonomy root `food_and_drink`, the same one the importer
 * uses (wiki/patterns/0028): restaurants, delis, bagel shops, bakeries, bars,
 * cafes. Groceries and liquor stores sit under `shopping` and stay out.
 */
export async function overtureInBox(box: Box, onProgress?: (done: number, total: number) => void): Promise<SourceRow[]> {
	const [w, s, e, n] = box;
	const files = await placeFiles();

	// Row groups whose bbox statistics overlap the box. Anything else is never fetched.
	const jobs: (() => Promise<OvertureRow[]>)[] = [];

	for (const { file, meta } of files) {
		let start = 0;

		for (let g = 0; g < meta.row_groups.length; g++) {
			const rows = Number(meta.row_groups[g].num_rows);
			const x = stat(meta, g, 'bbox.xmin');
			const y = stat(meta, g, 'bbox.ymin');
			const rowStart = start;
			start += rows;

			if (x && y && (x.max < w || x.min > e || y.max < s || y.min > n)) continue;
			jobs.push(
				async () =>
					// SAFETY: the columns named are Overture's schema, which is what
					// OvertureRow describes; anything absent reads as null.
					(await parquetReadObjects({
						file,
						rowStart,
						rowEnd: rowStart + rows,
						columns: ['id', 'names', 'bbox', 'taxonomy', 'addresses', 'operating_status', 'websites', 'phones'],
						compressors,
					})) as OvertureRow[],
			);
		}
	}

	let done = 0;

	const groups = await pool(
		jobs.map((job) => async () => {
			const rows = await job();
			onProgress?.(++done, jobs.length);

			return rows;
		}),
		8,
	);

	const out: SourceRow[] = [];

	for (const rows of groups) {
		for (const r of rows) {
			const lng = Number(r.bbox?.xmin);
			const lat = Number(r.bbox?.ymin);
			const name = r.names?.primary?.trim();

			if (!name || !(lng >= w && lng <= e && lat >= s && lat <= n)) continue;

			if (r.taxonomy?.hierarchy?.[0] !== 'food_and_drink') continue;

			if (r.operating_status && r.operating_status !== 'open') continue;
			const addr = r.addresses?.[0];
			const cuisine = category(r.taxonomy?.primary);

			out.push({
				source: 'overture',
				source_id: String(r.id),
				name,
				name_norm: normalize(name),
				lat,
				lng,
				address: addr?.freeform ?? null,
				locality: addr?.locality ?? null,
				city: addr?.locality ?? null,
				region: region(addr?.region),
				country: addr?.country ?? null,
				cuisines: cuisine ? [cuisine] : [],
				phone: r.phones?.[0] ?? null,
				website: r.websites?.[0] ?? null,
			});
		}
	}

	return out.filter((r) => r.name_norm);
}
