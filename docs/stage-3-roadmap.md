# Stage 3 implementation roadmap

## Release candidate

See [Stage 3 candidate qualification](stage-3-release-candidate.md) for the
native migration exercise, PR79 investigation, measurements, remaining gates,
rollback order and Safari checklist. The historical batches below record what
was known at each step. Release is on hold pending real-stack qualification.

## First local batch

The working base is `bb682310faf4e4411a01539793aade7830f20015`. Remote main and
the production version manifest agreed at intake. The manifest advertised
migration 033. No migration history or private production records were queried.
The affected UI paths use the existing Shopping document and command boundary.
No new flags, dependencies, APIs or database writes are required to roll out
the code. Remote environment overrides were not inspected.

| Area | Local change | Remaining qualification or dependency |
| --- | --- | --- |
| A1 | Compare every saved ingredient field within an actual section occurrence. Warnings and explicit removal share the same analysis. | Continue compatibility coverage for historical imports. Conservative authored differences can suppress a warning. |
| A2 | Planner uses authored yield. Shopping tags use selected yield. Standard ingredient export uses the same quantity, preparation and alternative rendering as recipe text. | Verify selected yields against frozen sources after edits. Check the remaining scaling and consolidation consumers. |
| A3 | The collection menu names the scope and count. JSON-LD retains the v2 extension with structured tags and times. Paste one exported entry into Add Recipe to review a new copy. | A collection with multiple entries requires selecting one object manually. A copy gets a new identity. Images, notes, favorites and related records are outside this import. Legacy v2 timing strings need a compatibility pass. |
| A4 | Normal and Store modes share the explicit snapshot of settled rows to hide. A later check does not join that snapshot. | Verify real command settlement, scrolling gestures, repeated taps, mixed bulk actions and Undo on authenticated mobile browsers and a physical iPhone. |
| A5–A6 | Keep the existing acquisition and command model. Planner badges use captured occurrence count, selected yield and source revision. Missing or stale revision evidence calls for review. | A contribution is a selection. It does not prove purchase coverage. Non-ingredient updates can conservatively trigger review. Test real revision changes, overrides and unrelated coverage. |
| B6 | Daily cards page through five display fields in stable name and UUID order. Calendar day rotation continues across month boundaries. Partial rows use a separate account-scoped query key so they cannot hydrate the editor. | Measure large collections, cold and warm navigation, search and mobile paint on real routes. Keep ranking and manual swap separate. |
| C2–C6 | Recipe menu → Request recipe audit → review and copy → paste into ChatGPT or Codex → Edit Recipe → Replace text → Review changes. Compare changed lines, edit and explicitly save, or leave without saving. | This first protocol updates ingredients and instructions at the same yield. It does not persist revision history. Changes compare by section and row position, so insertions can show multiple changed lines. |

### Audit exchange

The objective is editable. For example, request a skillet versus oven comparison,
then enter “keep the accepted seasoning and omit kidney beans” in the recipe-only
field. Only explicitly saved general preferences persist locally by account.
Clear the field and save to remove the stored override. Notes are opt-in.
Review the full request for private text before copying. No model is contacted
by Recipe Genie.

A v1 reply includes the recipe UUID, exact saved timestamp, rationale and either
a null revision or both complete section arrays. The existing persistence validator
checks the structures and quantities. A mismatched identity or revision fails
closed. A second revision guard applies at save. The ordinary text editor remains
available. Valid structure alone cannot verify culinary judgments or detect
every plausible but unintended quantity change.

For difficult sources, [ChatGPT file uploads](https://help.openai.com/en/articles/8555545-file-uploads-faq)
support a manual handoff subject to account limits. Attach source images or
documents directly in chat, request faithful extraction with unknown amounts
flagged, then review the result in Add Recipe. Check scanned pages against the
original. No session access, paid API or automatic transfer is involved.

### Measurements and evidence

- The initial focused run passed 277 tests in 13 files. The expanded run passed
  503 tests in 28 files, including
  editor, import, export, quantity, Planner, Shopping and dashboard cases.
  An interim audit assertion expected an undefined optional field to survive
  JSON serialization. The corrected test checks both section arrays. A separate
  type error in the comparison view was fixed by handling optional sections.
- A local Playwright harness mounted the Shopping component at 390 × 844 with
  40 synthetic rows, a simulated 250 ms confirmation and the real check-intent
  hook. Chromium and WebKit both moved the next target up 75 CSS pixels and
  retained 39 rows in the original Store view. Both retained 40 rows with
  zero displacement after the change. Normal mode stayed at zero in both.
  This measures one scrolled-list tap. The harness substitutes persistence and
  excludes authenticated shell behavior. The scripts and logs are local under
  `.codex-artifacts/stage3/`.
- A 137-card fixture reached all 137 entries in 35 days versus 12 reachable
  before. A synthetic compact JSON estimate with ten ingredients, six steps,
  no images and short names was 20,631 bytes for the original twelve full rows
  versus 19,345 for 137 card rows. The new payload grows with the collection.
  These are uncompressed estimates, not request timings.
- Docker Desktop's Linux engine pipe was unavailable. Database-backed E2E,
  hosted CI, independent review and device qualification remain outstanding.
  PR79 full browser qualification remains FAIL under Aaron's maintenance-only
  merge waiver, including the Chromium locator ambiguity and WebKit findings.
- Rollback is a code revert. No existing recipe or Shopping format was migrated.
  Saved browser preference overrides can be cleared separately.

## Portable backup and journal database batch

Collection actions → Cookbook backup uses a single authenticated snapshot,
independent of collection filters. Keep the downloaded JSON private. It contains
the account UUID, recipe UUIDs, authored ingredient evidence, sections, yield,
timings, image references, favorites, notes, journal events and feedback,
templates, weeks, Pantry, planner settings, confirmed Shopping document and
this device's saved audit preferences. New text and URL imports
retain the reviewed source under 034 unless deselected. Recipe detail fetches
the source on demand. Older missing originals cannot be reconstructed. Image
bytes, shares, session state, commands, receipts and Undo are excluded.

Version 1 accepts the same account only. A preview matches IDs and week dates,
lists conflicts and counts unchanged rows. Matching titles alone never replace
a recipe. Missing database records are inserted together under RLS. Existing
settings stay intact. Unresolved journal references stay in the file. A second
preview after confirmation allows an independent device preference import or
Shopping admission only when that destination is absent. An existing Shopping
row, including a cleared trip, is protected. A file is limited to 64 MB and a
trip must fit the normal command limits. Operational database recovery remains
separate.

Candidate 034 adds journal operation identity and optional feedback without
rewriting old events. No migration has been applied. A standalone PostgreSQL 17.12
backend with network authentication disabled exercised the exact function bodies
on synthetic tables inside a rolled-back transaction. Snapshot round trip,
foreign owner refusal, competing unique key rollback, lost-response replay and
intentional repeat passed. Single-user mode bypassed RLS even after changing
roles. A direct isolation assertion failed there. No policy assurance comes
from that run.

A separate password-protected loopback PostgreSQL 17.12 fixture ran the
functions with a non-owner role, baseline owner policies, Shopping read policy,
UUID triggers and resolvers from 009, 010 and 012 and history locking from 031.
The fixture required active RLS and checked direct cross-account reads of
recipes, Shopping and history. Isolation, weekly and template aliases, feedback
edits, invalid recipe rejection and the archive and retry assertions passed.
The transaction rolled back and the temporary servers were stopped. This used
synthetic tables, local grants and a simulated auth.uid(). Supabase Auth,
PostgREST, deployed grants, the complete schema and drift remain untested. The first migration integrity check saw an untracked SQL file
and failed. The registered, staged chain passed after the README and schema tip
were updated. The archive and related suites passed 78 tests across 6 files.
Do not release dependent UI before migration qualification. Roll back the client
first and retain additive columns and recorded feedback.

## Shopping reliability and interrupted reads

Check all and Uncheck are separate aisle actions. Each targets only settled,
visible rows in the requested state. Hidden purchases and pending rows are
excluded. Undo targets only confirmed changed rows with their inspected
coverage. Same-row reversals wait for the preceding write and carry its
acknowledgement version forward only when confirmed at that revision. Other
rows remain independently interactive. Two intermediate failures identified
the old immediate-dispatch expectation and a dropped follow-up on rejection.
The second intent now retains the original evidence on rejection, subject to
the normal uncertain-command fence.

A read-only snapshot stores only purchase labels, quantities, checked state
and owner/trip/revision information on the current device. It is a fallback
when a live list is unavailable. It never populates the writable query cache.
An interrupted admission or execution now exposes the original operation for
manual recovery after reload. A fresh read keeps trip and content epoch.
The command journal remains tab-scoped. No background replay or browser-close
guarantee is offered.

The focused suite passed 242 tests across 15 files. The isolated touch harness
again showed zero displacement and all 40 rows in both modes on Chromium and
WebKit. The authenticated mobile spec now exercises both modes. Its execution,
multi-device persistence, scrolling gestures and physical iPhone checks remain
outstanding.

## Cooking and external review

Device checkpoints retain yield, step, checks and timer deadlines by recipe,
owner and revision. Standalone Mark made retries reuse an operation and date
until confirmed by 034. Undo targets the returned event. Weekly state keeps its
existing RPC. The last 20 meals allow optional event-specific observations
with concurrent-edit detection. Including recent observations in an audit
requires opt-in.

106 tests passed across eight files. A simulated chili audit copied the request,
reviewed a returned change, edited and accepted it once, and checked the write
excluded unrelated fields. Clipboard and persistence were simulated. No model
quality or real account round trip is claimed.

## Discovery, Planner and meal exchange

Daily cards keep their coverage and now sort within each group by recent
history, favorites and short total time. The projection adds favorite to the
five fields measured above. Add and Swap prioritize unplanned choices, with
same-category preference for swaps. Search retains manual access. Zero days
of history exclusion survives loading the generation settings.

A closed Add meal dialog previously subscribed to the full recipe query on
Dashboard and Planner. It now invokes the full cookbook hook zero times until
opened. This does not imply zero other route requests. No route latency claim.

Add meal offers a manual ChatGPT or Codex request for up to ten unplanned
matches. The user supplies availability and constraints. A single proposal is
checked against the current shortlist, revision, week and schedule. Only the
explicit named Add action calls Planner. Shopping is unchanged. The 108-test
run covered invalid, stale and accepted proposals and the closed dialog.
Real model usefulness, authenticated timing and multi-device checks remain open.

## Combined qualification

698 tests passed across 47 files. A subsequent boundary lint failure moved
the source query from the disclosure component into a principal-scoped hook.
Branch lint, type checking, cycle, identity, test-skip, suppression and migration
guards passed. The focused rerun passed 83 tests with three Vitest worker
shutdown timeouts after the assertions completed.

## Bulk Undo and pending taps

The prior boolean inverse lost evidence of a partial purchase or a surplus.
Bulk Undo now restores the old purchase basis with version, purchase and
requirement checks. Tests start with three lemons bought, change demand to
five or two, undo a bulk action, verify the original evidence and reject replay.
A tap during a batch chains to that row's confirmed version without forwarding
Undo data. The first broad run overlapped edits and failed the new tap test.
The corrected focused run passed 74 tests and the full Shopping plus source
and detail rerun passed 1,122 tests in 50 files. Type checking, changed-file
lint, cycles and identity checks passed. The touch harness retained all 40 rows
with 0 px movement in Normal and Store modes on Chromium and WebKit. Keep this
as a regression requirement.

## Next independently verifiable batches

1. **A3 database qualification.** Exercise the candidate on disposable Supabase
   accounts with actual identity triggers, RLS, repeated imports and Shopping
   receipts. Check real historic shape compatibility before broad use.
2. **A2 and A4–A6 qualification.** Exercise actual saved selection, package,
   quantity and coverage fixtures through edits and retries. Close the mobile
   checks above before declaring Release A ready.
3. **B1–B2 and C3–C6.** Keep testing capture through repeated refinements,
   label the earliest known snapshot honestly and retain accepted decisions.
   Extend metadata and conflict review using measured correction cases. Add
   variation and new-recipe exchange after proving image, source and history
   preservation.
4. **B3–B5.** Verify browser reopening, receipt reconciliation and lost responses
   with authenticated users. Evaluate pending retention across browser restarts.
5. **B6–B8 and C7–C8.** Separate pantry membership from availability and
   exclusions. Qualify recommendations and explicit Planner acceptance with
   realistic accounts. Compare manual and assisted tasks for corrections, interactions,
   silent errors and user-rated results. Measure route and rendering bottlenecks
   before further optimization.

Keep the current stack, exact arithmetic and command architecture. Defer broad
taxonomy, full offline synchronization, inventory, occurrence modeling and paid
AI services. No release has met all of its acceptance criteria.

## Stage 4 follow-up deferred beyond Stage 5

- RG4-07 (P2) Bind meal responses to request constraints, reuse preferences and simplify explanation-only review. Decision history remains P3.
- RG4-08 (P2) Measure authenticated cold and warm routes and full-catalog payloads before considering changes.
- RG4-09 (P2) Clarify interrupted Shopping writes, local cooking checkpoints and same-owner archive limits, including image bytes and pending operations.
- RG4-10 (P2/P3) Defer richer recipe annotations, near-duplicate discovery, pantry quantity tracking and secondary planning improvements.
