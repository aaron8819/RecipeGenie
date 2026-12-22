# V1 and V2 compatibility, Phase 17

Baseline 9d370e3. V1 and V2 share one kitchen. Hosted writes remain unqualified. A successful read does not qualify a command.

## Evidence and limits

The disposable gateway uses two synthetic accounts and a local database with migration 034. A separate in-memory comparison used the actual V1 recipe, week, template and history mappers, recipe persistence validator, Shopping compatibility reader and list projection on the same rows as V2. The comparison included 42 recipes, 3 weeks, 11 templates, 19 events and 2 active trips. It checked recipe identity, selected metadata, title-only edits, scheduling, event links, purchase references and check states. The first comparison of check states found cups incorrectly reported as needing review after V1 normalized them to teaspoons. The corrected comparison passed on both accounts.

The existing verified owner's current trip was read in memory with a scoped read-only query. V1 accepted its version 4 document. V2 matched purchase references, ordering, names, quantity presence and checks on these simple reminders. No live changes were made. This does not cover every possible trip. The fixture diagnostic suffix "needs-validation" means independent validation is required for each document.

| Workflow | V1 to V2 | V2 to V1 and limitations |
| --- | --- | --- |
| Recipes, creation and editing | Canonical UUID selects records regardless of legacy text key. Malformed summaries are counted and skipped. | New rows use the same UUID for both keys. V1 mappers accepted fixture records. V2 patches guard owner, UUID and updated_at. V1 has no equivalent general revision guard. |
| Metadata, favorites and yield | Tags, category, time, authored yield and favorites load. Non-integral or out-of-range scaling needs review. | Favorite writes patch only that field. Editor omits unchanged fields and preserves the separate servings projection. Edit authored yield in V1. |
| Ingredients, exact quantities and packages | Group order, fractions, ranges, package sizes, alternatives and ambiguous unscaled wording are exercised by tests. | Unchanged lines retain original JSON, including modifiers and package evidence. Duplicate wording matches in occurrence order. A change to a line replaces that line. New structured packages are unsupported. |
| Images and imports | Imported canonical sections read like manual recipes. V2 omits stored photos. | Image references and omitted prep and cook times remain untouched. Paste accepts headed text. Use V1 for URL imports, image changes, sharing and deletion. |
| Planning, scheduling and rearranging | Week dates anchor offsets. Multiple meals, unassigned recipes and cooked membership round-trip. | V1 reads UUID arrays and day maps. V2 compares the original timestamp, membership, assignments and cooked state before edits. One recipe per week, no repeat slots. Concurrent V1 direct writes can still overwrite schedules. |
| Templates | V1 and V2 understand saved UUID membership and days. | Local saves and application use the same fields, skip missing or already planned recipes and omit cooked state. Duplicate save after a lost response remains unqualified. |
| Grocery generation and manual additions | Reads versions 1 through 4. V4 preserves frozen source choices, independent legacy items and manual reminders. | Disposable writes use the V1 command planner and Shopping RPCs through the fixture. The fixture is unsuitable for hosted use. Never write the table directly. |
| Checkoffs, corrections and exclusions | V4 uses V1 purchase references, saved order, explicit visibility and coverage. Uncertain acknowledgements show Review. Older trips preserve supported corrections. | Same-unit and bounded scalar conversion checks use exact arithmetic. Unmatched corrections warn. Use V1 for unavailable corrections, organization and legacy resolution. |
| Pantry | Owner-filtered reads are paginated. Unsupported trips leave Pantry visible. | Local Shopping commands move items into Pantry. Actual owner trip qualification did not move any item. |
| History and Kitchen Journal | UUID-linked events, including repeats, remain distinct. Journal uses the requested week and accounts for unavailable recipes. | V1 accepts local event rows. A manual insert lacks retry identity. Avoid retrying an unconfirmed result without reloading. Verify local noon across server and device time zones before hosted writes. |
| Planned cooking and Undo | Existing made flags and events remain readable without 034. Older events lack reliable planned provenance. | See below. Manual and planned events must never be matched by recipe and date alone. |
| Preferences | Week start including Sunday, saved trip exclusions and aisle ordering are consumed. | Other settings remain in V1. No account preference migration or default overwrite. |

## Migration decision

Keep production on 033 for read-only use. Ordinary schedules, templates, recipe writes and Shopping do not depend on 034. Migration 032's weekly toggle appends history even on a repeated mark. Unmark removes the latest event for that recipe, which can be a different cook. The local 034 function binds Undo to an event ID, owner, recipe and planned week, but does not change V1's toggle. Applying 034 alone would leave that cross-app risk. Keep planned cook and Undo restricted until both callers are qualified together. Never backfill planned provenance from dates.

## Remaining qualification

Use synthetic kitchens for collisions, dropped responses and mixed-version trips. The full V1 browser-to-V2 browser round trip, stale V1 edits, idempotent manual cooking, interleaved Undo and production writes remain unverified. Existing V1 remains the fallback. Do not treat this matrix as release approval.
