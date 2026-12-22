## Scope and testing

- Do what was asked. If you notice other work worth doing, list it at the end
  and leave it alone. Wiki notes (below) are part of the task, not extra work.
- Run the `*:test` script for what you changed, once. At the end, run every
  `*:test` script in `package.json` once; together they take seconds.
- Run `npx oxlint <files you changed>` and add no new errors. The repo has a
  large lint backlog: don't fix old errors unless asked.
- Don't benchmark, compare old and new, or re-run passing tests unless asked.
- For a bug that's hard to reproduce, or a risky change like a migration, check
  as much as you need to.
- Do independent thinking. Another agent's objection is input, not an order:
  check it against the code. The rules in this file still hold.

## Agent knowledge base

`wiki/` is this repo's persistent knowledge base (`wiki/README.md` explains it).

- **Before non-trivial work**, read `wiki/index.md` and open any pattern whose
  "applies when" matches the task.
- **After finishing**, if you hit a failure/dead end or found a reusable strategy,
  root-cause it into a `wiki/patterns/NNNN-slug.md` file, add its row to
  `wiki/index.md`, and append one dated line to `wiki/logs.md`. Do this even if the
  task failed.
- **Promote** a pattern's actionable core into this file once it has proven useful
  across more than one session. The wiki is never reset.

## The archive is off limits

`src/pages/archive/` holds retired features, frozen exactly as they came off the
page they used to live on. **Do not read, edit, refactor, lint-fix, rename or
delete anything in that directory**, through any tool, Bash included. It is not
reference material and it is not maintained. Permissions and a hook block it. It
is still built, so check `wiki/patterns/0026-archive-imports-keep-lib-exports-alive.md`
before you delete or rename a `src/lib` export.

The only editable part is the listing at `src/pages/archive.astro`. Archiving
something new means moving the code into `src/pages/archive/` untouched and
adding a row there.

## American English

Everything in the repo is written in American English: page copy, comments,
identifiers, docs and the wiki. Color, behavior, center, meter, normalize,
labeled, gray, catalog, toward. Keep British spellings only where they are
someone else's: proper names (Vista Theatre, the Sceptre imprint), external
data keys (OSM's `neighbourhood`), URLs (amctheatres.com) and the `aria-labelledby`
attribute.

## Visual checks

Anything whose correctness is visual — layout, overlap, a share card, a chart —
gets looked at, not reasoned about. Shoot the affected page once, fix what's
wrong, and shoot again only after a fix:

```
npm run shot -- month/2026-08                                  # → tmp/shot.png
npm run shot -- month/2026-08 tmp/card.png --el "[data-card]"  # one element
npm run shot -- films tmp/films.png --width 1400 --full
```

`scripts/shot.mjs` starts its own dev server, shoots with Playwright at 2x and
stops again — open the PNG with the Read tool. It needs `.env` in the worktree
(`cp ../../../.env .env`; worktrees don't inherit untracked files). Owner-only
pages need no login: `requireOwner()` is true in dev, unless `.env` sets
`OWNER_DEV=0` for the visitor view. Pass the route WITHOUT a
leading slash — Git Bash rewrites `/month` into a Windows path. See
`wiki/patterns/0002-screenshot-the-page-yourself.md`.

## Page headers

Every page header has the same dimensions. They live once, as the `--ph-*`
variables in `SiteHeader.astro`'s global style; a page brings its own typeface
and color and never its own numbers.

- `--ph-top` under the nav, `--ph-gap` from back link to title, `--ph-title` and
  `--ph-title-lh` on the h1, `--ph-below` after it. A ruled `.topbar` puts
  `--ph-rule` on each side of its line.
- No mobile override of the title size, and no top padding on the box that
  holds `<SiteHeader>`: it pushes the nav down the page.
- To change a dimension, change the variable, so every page moves together.

`npm run headers:test` checks this and runs first in `npm run build`. Titles
beside artwork or on a floating panel are the only exceptions, listed in
`OWN_TITLE` in `scripts/page-header.test.mjs`.

## The site does not move

Nothing on the page animates. The content is the point, and motion pulls the eye
off it. No `transition`, no `@keyframes`, no JS-driven tween, no scroll effect,
no hover lift, no fade or slide on anything opening or closing. State changes are
instant: a drawer is shown or hidden, a hover changes color on the frame it is
hovered.

The one exception is a loading spinner on a pending request. Adding a second
exception needs a reason better than "it feels nice".

The only `prefers-reduced-motion` blocks left guard that spinner. Don't add one
to guard a new animation; drop the animation instead.

## Development

When starting the dev server, use background mode:

```
astro dev --background
```

Manage the background server with `astro dev stop`, `astro dev status`, and `astro dev logs`.

## Database migrations

Schema lives in `supabase/migrations/`, named `NNNN_name.sql` and applied in
order. The number is the version recorded in the database, so it must be unique
and must never be reused.

**Anything applied to the project must be committed as a file with it.** Running
SQL through the Supabase dashboard, the MCP tools or by hand without adding the
matching migration breaks the repo in two ways, both of which have happened
here:

- The repo can no longer rebuild the database. A fresh `supabase db push`
  produces a schema missing whatever was only ever applied by hand.
- A later file that reuses the taken number is **silently skipped**.
  `supabase db push` compares versions against the applied history, not
  contents, so it sees the number is applied and never reads the file. Editing
  that file afterwards ships nothing.

Before writing a migration, check the applied history as well as the directory
— they can disagree. With the Supabase MCP that is `list_migrations`; the same
rows are in `supabase_migrations.schema_migrations`, whose `statements` column
holds the SQL of anything applied without a file, should one need
reconstructing. See `0027_merge_duplicate_theaters.sql`, which was recovered
that way.

**Indexes need a query that uses them.** The database sits near the free-tier
size cap, and `0069_drop_unused_indexes.sql` removed 41 indexes (≈41 MB) that
had never been scanned once. Before adding one, name the query it serves and
check that the table is big enough for the planner to pick it over a seq scan
(`explain` it). A new filter, sort or join on a large table is a good reason;
"this column might get searched" is not. Unique/primary keys are exempt: they
enforce constraints.

## Documentation

Astro docs: https://docs.astro.build
