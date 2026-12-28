# Stage 3 candidate qualification

**Application under test** — `codex/stage3` at `719039af4f4123c6d0aeb7303ee8ddae86809fdd`, based on `bb682310faf4e4411a01539793aade7830f20015`. Qualification commit `022fcd44ea2011939b5f84cc73648a713657f59e` changes only the test diagnostics and their assertions. The report and roadmap follow in a documentation-only commit. No deployment, merge, push, independent sign-off or production data access.

**Decision** — Suitable for independent code and local evidence review. Hold release and full Stage 4 acceptance. The highest-risk missing evidence is authenticated persistence through the real Supabase and browser boundary.

## Acceptance and severity

| Priority | Result | Evidence or missing sign-off |
|---|---|---|
| P0 release gate | Open | No isolated Supabase project available. The only connected Recipe Genie project is production. No native Auth or PostgREST executable available. Native PostgreSQL does not certify those services, Storage, schema cache, platform grants or generated type parity. |
| P1 release gate | Open | Run current deployed client and candidate against the same qualified non-production schema. Check actual session isolation, explicit update conflicts, lost responses, concurrent tabs and a second device. |
| P1 release gate | Open | Authenticated creation, editing, scaling, historical imports, Planner selection, aisle changes, partial purchases, Undo, refresh, termination, cooking completion and feedback require persisted browser evidence. PR79 remains FAIL under Aaron’s maintenance-only waiver. |
| P1 mobile gate | Open | Physical iPhone Safari and authenticated WebKit. Local touch harness covers geometry in isolation. |
| P2 limitation | Documented | Shopping’s pending journal is tab scoped. The retained snapshot is read-only. Closing the browser during an uncertain command can require manual reconciliation. Do not blindly repeat a write. |
| P2 limitation | Documented | Same-owner recovery only. Existing settings and trips are protected, including cleared trips. A file is not a complete account clone. |
| Optional | Deferred | Image packaging, account transfer, broader device synchronization and automatic AI integration. No new dependencies or recurring costs. |

## What to reproduce

Use the supported runtime from [developer workflow](developer-workflow.md) and run npm commands in `web/`. These local tests use synthetic data.

- `npm run test -- --run --maxWorkers=2 shopping recipe-detail-page recipe-dialog-image-flow portable-cookbook` passed 1,122 tests across 50 files in the preceding candidate run.
- `npm run test -- --run --maxWorkers=2 qualification-outcome recipe-audit recipe-dialog-image-flow meal-suggestions portable-cookbook add-recipe-to-plan-modal` exercises the bounded diagnostics and reviewed workflows.
- `npm run typecheck`, `npm run check:migration-references`, `npm run check:recipe-uuid-identity` and `npm run check:cycles` are local checks. See the [roadmap](stage-3-roadmap.md) for earlier failures and reruns. Counts overlap.
- Local-only scripts and receipts are under the worktree’s ignored `.codex-artifacts/stage3/`. Browser harnesses mount actual components with synthetic inputs. They do not exercise authenticated networking. Do not upload raw diagnostics or authentication state.

### Qualification checks

Type checking, ESLint on the three qualification files, staged artifact and E2E hygiene checks passed. All eight diagnostic tests also passed using Node's test runner against the same TypeScript module with only the test import adapted. The initial focused Vitest run was incomplete. Ten tests passed in two files and four other workers timed out at startup. The same six files passed all 58 tests in 304.50 seconds using `--pool=threads --maxWorkers=1 --testTimeout=60000` in place of `--maxWorkers=2`.

## Database evidence and limits

A password-protected, loopback-only Windows PostgreSQL 17.12 instance ran the application SQL from 001 through 034. The fixture supplied stand-ins for the platform roles, Auth user table, session identity, Storage objects and folder helper, plus the publication. It omitted pg_net, pg_graphql and supabase_vault extension creation from 001 in memory. The repository SQL stayed unchanged. Logical replication was unavailable. This is partial chain evidence. No Supabase project was altered. Both temporary database servers shut down.

The fixture used separate sessions with the authenticated role and synthetic subject claims. Row security was active on recipes. Authenticated could execute the snapshot and anon could not. Each synthetic account received three real seed recipes. An initial check incorrectly expected zero rows for account B. The corrected check required B’s three seeds and zero visible A rows. B’s attempt to import A’s archive failed. An old-shape recipe and journal insert succeeded without the added fields. Two parallel calls with one cook operation returned event 2, distinct from the first journal entry. A concurrent import race produced one insert and one primary-key conflict. After editing the new recipe, another attempt failed and preserved the edited notes. The cookbook reader accepted the SQL output containing four recipes and two journal entries and proposed zero inserts on repeat. Earlier rollback fixtures tested atomic failure late in an import.

To repeat the native checks in this worktree, use the isolated synthetic fixture recorded in `.codex-artifacts/stage3/native-rc.py` with its adjacent exercise, more and next Python files. The harness creates a fresh temporary directory and loopback port. It has no hosted target parameter. Run only on a disposable local target. The saved evaluation script consumes the synthetic seedbook. No application install or runtime depends on these harnesses. The actual-stack qualification must independently replay the unmodified chain through 033, exercise the old client, apply 034, repeat the old flows, then exercise the candidate and compare database rows, command receipts and Storage reads. Test historical captures from supported formats, concurrent edits between preview and commit, and disconnection before admission and after commit. Confirm both users see only their own records through PostgREST. A denied cross-owner write, key conflict and stale retry are expected negative cases.

### Backup boundaries

* Standard JSON-LD exchange creates a new recipe identity. Version 1 cookbook JSON is private same-account recovery. It contains identities, exact authored evidence, accepted import sources when retained, notes, favorites, image references, journal, weeks, templates, Pantry, settings, device audit preferences and confirmed Shopping. The 64 MB file ceiling and separate command size limit apply. Missing historical provenance cannot be recovered.
* Preview matches identities, detects duplicate keys and keeps conflicting records. Database rows insert together. Device preferences and a missing Shopping trip need separate acceptance. The native new account already had settings and a Shopping document. Those restore actions are unavailable on such an account even if the trip looks empty. A changed title with a different UUID can represent a legitimate separate recipe. Matching by title would risk discarding it. Interrupted or uncertain confirmation requires a fresh preview and comparison with the source. Counts and conflicts need review. There is no universal zero-loss guarantee for untested files or external assets.
* Images require an object manifest, byte checks, path ownership checks and coordinated retry if an upload fails. Existing storage supports individual objects, but a JSON link cannot resurrect deleted bytes. Cross-account recovery needs verified ownership transfer and remapping of recipe, plan, journal, image and frozen Shopping references. Shares, authentication, pending commands, sessions, receipts and Undo carry permissions or transient state. Keep these out of cookbook import.
* Operational disaster recovery uses the separate [database runbook](../scripts/database/README.md), verified archives, environment identity checks and restore rehearsal. Do not use the cookbook download as the release backup.

### Deployment and rollback order

1. Require independently confirmed target, clean migration history, reviewed checksums and a qualified recovery path. Follow the [schema runbook](../supabase/SCHEMA.md#migration-workflow-runbook). Its reviewed single-tail preflight is `npm run db:preflight -- --expected-pending 034` from web on the authorized linked target. Stop on drift or a mismatched project. No production authorization is implied.
2. Confirm the operational backup and recovery requirements before any separately authorized production application. Apply only the reviewed additive migration via the existing runbook. Verify grants, owner policies, trigger writes, generated types, PostgREST visibility and old-client compatibility before releasing the new client.
3. Release the client only after the database checks pass. Use the documented release verifier first, bound to the actual deployment and expected commit. Check a synthetic create, edit, export, preview and cook through the real API.
4. On client regression, roll back to the verified previous client after authorization. Keep the additive columns, journal events, import sources and functions intact. Stop writes on suspected corruption and follow the recovery runbook. Do not drop columns or alter migration history to suppress a check.

## Browser and performance

[PR79](https://github.com/aaron8819/RecipeGenie/pull/79) reported the same meal action in Today and This week at both widths. Commit `412959f` already scoped the locator to the Today’s meals region and asserted one match. WebKit stopped at Edit on desktop and reported Shopping during a mobile lost-response test. That stage previously survived past the click. The qualification change adds fixed, privacy-safe stages for yield, submit, close, focus, receipt checks and restoration. No assertions were removed or retried automatically.

In `cards.cjs`, 24 actual RecipeCard instances rendered from 250 synthetic recipes with ten ingredients and six steps each. Focus, Enter, menu item click and callback passed for both Shopping and Edit at 390 and 1440 in Chromium and WebKit. Callbacks were observed locally. This does not prove that the full dialog, network recovery or focus handoff succeeded. No reproducible production defect in the menu itself was established.

| Measurement | Baseline | Candidate |
|---|---:|---:|
| Store next-target movement after one confirmed tap, 40 rows at 390 × 844, simulated 250 ms persistence | 75 px, 39 rows left | 0 px, all 40 rows in Chromium and WebKit |
| Normal mode movement | 0 px | 0 px |
| Cookbook reach over 35 days | 12 of 137 | 137 of 137 |
| Closed Add meal full-query hook invocations | 1 per mount | 0 |

Keep the zero-displacement requirement. Check it before and after any change to ordering, hidden items, receipts or optimistic state. The original synthetic payload estimate predates adding favorite to the card projection and is unsuitable as a final network measurement.

| Engine and width | First / repeat render, ms | Search, ms | Generate 7 meals, ms |
|---|---:|---:|---:|
| Chromium 390 | 98 / 145 | 0.74 | 0.13 |
| Chromium 1440 | 105 / 471 | 1.09 | 0.07 |
| WebKit 390 | 5137 / 1119 | 6.4 | 0.10 |
| WebKit 1440 | 80 / 3034 | 1.60 | 0.20 |

These are local component timings from scheduling a render to the second animation frame. Repeat renders recreate callbacks. Search and generation are median per-call times over 51 groups of 10. The host also showed worker startup timeouts. The extreme WebKit variance needs a quiet-device rerun. These single renders are not route times. No matching pre-change route measurements or authenticated cold/warm navigation samples were obtained. At 390 px in Chromium, one Store check measured 37 ms from click to the second animation frame with a 250 ms simulated write. The next target stayed at 0 px displacement. One cooking Next step measured 43 ms and saved index 1. These are interaction samples, not percentiles or network times. Timer JSON and deadline restoration took about 31 µs per operation in Node over 31 groups of 1,000.

No runtime dependency changes were needed. The source disclosure loads only on demand, the card projection is isolated from editable rows, and the existing command boundary owns Shopping writes. Do not collapse purchase evidence into booleans or remove receipt guards for a shorter implementation. The measured search and generation costs do not justify a new index or caching layer. No speculative performance changes were made.

## Personalized exchange

Codex authored representative answers within the existing session. The local evaluation replayed them through the application parsers, with no external service call. This is a qualitative task review, with no blind model trial, user rating or taste test.

| Scenario | Result and correction effort |
|---|---|
| One-pan turkey chili | Keep 1 lb turkey, 2 tsp chili powder, 1/3 cup stock, one 14 oz can of tomatoes and lime. Brown before crumbling and briefly bloom the spice before adding liquid. Two existing steps revised, zero added ingredients, pans or steps. Plausible flavor benefit. Preserve the original doneness guidance in a real recipe. |
| Second refinement | The edited snapshot preserved the lime and full package. The prior response was rejected against the new timestamp. The explanation-only follow-up retained the current method and produced no proposed write. A new request is required after edits. |
| Measurement and identity | JSON round trip preserved every serialized ingredient field. A first test compared JavaScript undefined properties that JSON omits. The corrected test compares serialized data. Editor tests separately guard against writing unrelated fields. |
| Wednesday dinner | The answer selected the 25-minute stovetop favorite over a 55-minute oven dish for a 30-minute, no-oven request. It identified what to check, including the amount of stock, without claiming inventory. No scheduling correction required. |

The audit request was 3,055 characters, the revision reply 2,016 and the meal request 3,995. The tested replies needed no manual JSON correction. Copying a complete structure for a two-step change is the main friction. The workflow still requires comparing amounts, reviewing choices and explicitly accepting. A valid response can contradict a preference or remove a decision. The application cannot verify taste or culinary intent.

## Physical iPhone Safari checklist

Use a disposable owner and synthetic recipes. Record iOS version, viewport, result and any changed row or event count.

- [ ] Import a fraction and a package, edit notes, favorite, scale, reload and compare exact source and display.
- [ ] Add selected ingredients from Planner. Scroll a long aisle in Normal and Store. No accidental checks or adjacent-target movement after confirmation.
- [ ] Check all in a mixed aisle, reverse one pending tap, uncheck and Undo. Change demand above and below acquired quantity. Confirm unrelated purchases stay intact.
- [ ] Disconnect before submission and after sending. Refresh, reconnect and verify the receipt before retrying. Close and reopen the tab. Check whether the retained state is clearly marked and verify against the live trip. Check a second device and switch accounts.
- [ ] Resume yield, step, checklist and timer after lock, reload and browser reopening. Retry completion after response loss. Confirm one journal entry, feedback and exact Undo.
- [ ] Open Edit and Shopping from cards and Today. Check keyboard dismissal, scrolling, dialog close and focus return. Preview the same backup twice and verify no duplicate or replacement.
