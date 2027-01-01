// Reads /recipes from Supabase, and pulls three files from the private jqiao2/recipes
// repo into it: recipes.json and hiking-foods.json, which Muse writes (it never sees
// the database), and cookbook.json, the recipes from printed books.
import { supabaseAdmin } from './supabase';
import { cookbookFile, hikingFile, recipesFile, type Recipe, type RecipeListing, type RecipesFile, type SkippedRecipe } from './recipes';

const SOURCE = 'https://api.github.com/repos/jqiao2/recipes/contents';

const LISTING =
	'id, title, creator, source_url, added, section, type, cuisine, tags, key_ingredients, ingredients, prep_minutes, cook_active_minutes, cook_waiting_minutes, completeness';

// ponytail: reads all rows and filters in JS, and PostgREST stops at 1000 rows.
// Move the filters into the query if the library gets near that.
export async function listRecipes(): Promise<RecipeListing[]> {
	const { data, error } = await supabaseAdmin
		.from('recipes')
		.select(LISTING)
		.order('added', { ascending: false })
		.order('title');

	if (error) throw new Error(error.message);

	return data;
}

export async function getRecipe(id: string): Promise<Recipe | null> {
	const { data, error } = await supabaseAdmin.from('recipes').select('*').eq('id', id).maybeSingle();

	if (error) throw new Error(error.message);

	return data;
}

export interface RecipeSyncResult {
	synced: number;
	removed: number;
	skipped: SkippedRecipe[];
}

/** Make the table match the parsed files. The repo is the source of truth and the
 *  site edits no recipes, so an id missing from every file is deleted, and a
 *  truncated file is put right by the next good one. A run that skipped an entry
 *  or read an empty file deletes no rows: the skipped entry may be one of them. */
export async function saveRecipes(files: RecipesFile[]): Promise<RecipeSyncResult> {
	const recipes = files.flatMap((f) => f.recipes);

	const skipped = files.flatMap((f) => f.skipped);

	let removed = 0;

	if (recipes.length) {
		const { error } = await supabaseAdmin.from('recipes').upsert(recipes);

		if (error) throw new Error(error.message);
	}

	if (files.every((f) => f.recipes.length) && !skipped.length) {
		const { data: rows, error } = await supabaseAdmin.from('recipes').select('id');

		if (error) throw new Error(error.message);

		const keep = new Set(recipes.map((r) => r.id));

		const stale = rows.map((r) => r.id).filter((id) => !keep.has(id));

		if (stale.length) {
			const { error: deleteError } = await supabaseAdmin.from('recipes').delete().in('id', stale);

			if (deleteError) throw new Error(deleteError.message);

			removed = stale.length;
		}
	}

	return { synced: recipes.length, removed, skipped };
}

async function fetchFile(name: string, format: typeof recipesFile | typeof cookbookFile | typeof hikingFile): Promise<RecipesFile> {
	const token = import.meta.env.RECIPES_GITHUB_TOKEN;

	if (!token) throw new Error('RECIPES_GITHUB_TOKEN is not set');

	const res = await fetch(`${SOURCE}/${name}`, {
		headers: {
			Accept: 'application/vnd.github.raw+json',
			Authorization: `Bearer ${token}`,
			'User-Agent': 'jqiao-site',
		},
	});

	if (!res.ok) throw new Error(`GitHub answered ${res.status} for ${name}`);

	return format.parse(await res.json());
}

/** Every file is read before anything is written, so a missing one changes nothing. */
export async function syncRecipes(): Promise<RecipeSyncResult> {
	return saveRecipes(
		await Promise.all([
			fetchFile('recipes.json', recipesFile),
			fetchFile('cookbook.json', cookbookFile),
			fetchFile('hiking-foods.json', hikingFile),
		]),
	);
}
