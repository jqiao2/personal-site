# Anon reads go through column grants on logs and restaurant_visits

**Type:** failure-mode
**Applies when:** a migration adds a column to `logs` or
`restaurant_visits`, or a visitor-facing read on one of them starts failing with
"permission denied for column".

## What happens

Migration 0089 replaced the anon role's table-wide SELECT on these three tables
with a column list, so the anon key can no longer read `private_note` /
`private_notes`. Postgres can't revoke one column out of a table-wide grant, so a
list is the only way. The catch: a column added later is invisible to anon
**and to every `security_invoker` view built on the table**
(`restaurant_places`, …) until something grants it. A view
that names the new column then fails for every visitor.

0092 then took the anon role off `activities`, `restaurant_diary`,
`logs_with_movie` and others altogether: see
[0051](0051-owner-data-is-read-with-the-service-role.md).

## Fix

Next to `alter table … add column`, add
`grant select (new_column) on public.<table> to anon, authenticated;` unless
the column is private. Owner-only reads of private columns use `supabaseAdmin`
(see `getDiaryEntry`, `getVisitPrivateNote`, `getActivityPrivateNotes`).

## Checking a grant change safely

Run the migration inside a `do $$ … $$` block, `set local role anon`, select
from each view, and end with `raise exception` carrying the counts. The
exception rolls everything back, so nothing is applied, and its message tells you
whether the views still read.

## Related

Inline JSON for client scripts goes through `jsonForScript` (src/lib/json-script.ts),
never a bare `JSON.stringify` in `set:html`: a `</script>` in a title would
otherwise end the block.
