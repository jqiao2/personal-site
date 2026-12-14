// Re-import every gazetteer source and city that was imported whole, dropping
// what each source no longer lists. Run from a machine with the .env:
//
//   npm run places:refresh            (dry run: fetches and reports)
//   npm run places:refresh -- --commit
//
// Areas loaded ad hoc ("load places near me") are not refreshed here; loading
// one again from the site, or `npm run places:import -- overture --near …`,
// does that.
import { spawnSync } from 'node:child_process';

const commit = process.argv.includes('--commit');

const RUNS = [
	['dohmh'],
	['nys'],
	['overture', '--bbox', 'nyc'],
	['overture', '--bbox', 'san-diego'],
	['overture', '--bbox', 'seattle'],
];

const failed = [];

for (const run of RUNS) {
	console.error(`\n== ${run.join(' ')}`);
	const args = ['--import', './scripts/ts-hook.mjs', '--env-file=.env', 'scripts/import-place-source.mjs', ...run];

	if (commit) args.push('--commit', '--prune');
	const { status } = spawnSync(process.execPath, args, { stdio: 'inherit' });

	if (status !== 0) failed.push(run.join(' '));
}

if (failed.length > 0) {
	console.error(`\nfailed: ${failed.join('; ')}`);
	process.exit(1);
}
