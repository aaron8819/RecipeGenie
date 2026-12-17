# Shopping domain reference

## Qualitative whole-produce purchase estimates

Recipe capture keeps missing recipe quantities as `As needed` source
evidence, rather than persisting the normalization default as an exact recipe
quantity. Captured raw occurrences retain the original ingredient unchanged.
Structured qualitative wording is preserved too.

Purchase display alone estimates one item per `As needed` occurrence for the
existing supported whole purchases: onion, lemon, and lime, with no unit or
`count`. Row and Copy share the same sum and name, e.g. `1 onion (estimate)` or
`3 onions (estimate)` for two counted onions plus one qualitative occurrence.
View sources still shows `2 onions` and `As needed onion` separately. Measured
produce, herbs, salt, oil, sauces, and unsupported purchases receive no estimate.

The estimate stays one per occurrence at every selected yield. There was no
documented qualitative estimate scaling contract; the former numeric default
incidentally went through ordinary scaling. Qualitative source wording never
scales into an exact quantity. Purchase identity, persisted requirements,
completion coverage, and source occurrence IDs do not use the display estimate.
Historical frozen Shopping captures are not silently rewritten; captures made
before this correction may need explicit recipe reselection to restore their
qualitative quantity. This change introduces no migration or background repair.

Shopping stores one owner document. Supported old documents read without writes;
explicit initialization produces V4. The authenticated `/api/shopping` boundary
admits commands, plans against authoritative state, and commits through the
service-only `shopping_commit` transaction. The browser never replaces a document.

## Runtime ownership

| Files | Authority |
|---|---|
| `shopping-compatibility.ts`, `shopping-initialization.ts` | Strict V1–V4 readers, explicit initialization and preserved legacy evidence |
| `shopping-command-client.ts`, `app/api/shopping/route.ts` | Owner/payload-bound admission and retry |
| `shopping-command-planner.ts`, `shopping-initialized-command.ts` | Authoritative command validation and pure planning |
| `shopping-document.ts`, `shopping-view.ts`, `shopping-quantity-display.ts` | Frozen-source projection and lossless rendered operands |
| `shopping-coverage-runtime.ts` | Exact buyable coverage, alternatives, packages and old-evidence recheck |
| `shopping-organization.ts`, `shopping-target-order.ts` | Shared purchase placement, hidden/dormant slots, versions and relative inverses |
| `hooks/shopping/use-shopping-document.ts` | UI command adapters, owner fencing, monotonic cache reconciliation and confirmed feedback |
| `shopping-list.tsx`, `shopping-organization-dialog.tsx` | Sources, extras, completion, recovery, drag and keyboard organization |

Resolved manual amounts are extras, added to compatible recipe demand. Reminders
remain visible operands. Re-adding a recipe replaces its selected frozen snapshot
and exact yield; it does not add another occurrence. Source controls use recipe
UUIDs, including hidden or empty selections and duplicate titles.

Manual wording and quantity commands compare the inspected touched-field versions
and a shared identity/visibility guard. Purchase-equivalent wording and quantity
edits can commute; same-field changes (including value-return ABA) conflict.
Explicit unchanged replacement fields still count as intent; forms omit unchanged
fields and preserve explicit quantity clearing. Legacy edits retain whole-record
checks. Rebind, removal/restoration and Shopping-to-Pantry/visibility changes
advance the shared guard; their whole-item version checks remain intact.
Migration 029 adds optional `identity.fieldVersions` without rewriting old rows.
Missing field history starts from the existing whole-item version. Only a
successful command records new history; reads remain pure.

Completion acknowledges the inspected buyable basis. Demand changes retain checks
only when coverage is proven. Alternative constraints, unknown package sizes,
ranges and unknown quantities remain conservative. Unsupported V1 coverage is
preserved and requires one explicit recheck; it is never silently upgraded.

One purchase key owns remembered category/default/position across equivalent
manual and recipe parts. Commands establish missing slots. Moves splice only the
moved key; projection, filters, reload, source removal and Clear never compact
dormant slots. Reset Position, Reset Category and Clear are distinct operations.

V4 `tripVisibility` owns explicit bucket choices by purchase key, independently
of active sources, placement and completion. Recipe refresh/removal, manual
removal/rebind and coordinated recipe deletion retain dormant choices. Equivalent
manual/recipe demand uses the same choice on return. Clear removes it; bounded
Undo restores it as content while preserving later organization. Migration 030
extends validation, content snapshots and coordinated deletion without rewriting
existing rows. Commands recover only consistent retained legacy bucket evidence;
already-pruned choices and contradictory history cannot be reconstructed.

Clear starts a new trip and retains organization. Its single inverse is bounded
to 1 MiB and ten minutes. Undo requires unchanged content epoch and existing owned
recipe sources under transactional locking; organization-only changes survive.
Restoration uses frozen evidence in a new generation. Organization Undo is a
separate session-local conditional inverse. Retry receipts last fifteen minutes,
with 256 owner admission slots; retries do not extend inverse lifetimes.

## Compatibility that must remain

- V1–V3 structural readers and V3 projection/settings UI support old documents
  before explicit initialization. `ShoppingSettingsModal` and
  `useUpdateShoppingConfig` still have this production caller.
- Legacy independent rows remain visible, editable, removable and recoverable.
  Explicit resolution preserves raw evidence and binds confirmation to the
  reviewed revision. Recovered placement is not guessed again on reload.
- Revision-fenced older command shapes remain for receipt/payload compatibility.
  Direct REST/RPC writers remain denied by database grants and fences.
- Invalid/unsupported whole documents remain preserved and read-only. Pantry
  failure is unavailable data, never an empty successful dependency.
- Historical migrations and fixtures remain. The former client CAS implementation
  is retained only in `src/test/shopping-legacy-persistence.ts`; its production
  callers were replaced by the command boundary. The conflict error/type module
  remains shared with current callers.

## Detailed contracts and verification

See [boundary and fences](shopping-slice6.md),
[initialization and recovery](shopping-slice7.md),
[coverage and lifecycle](shopping-slice8.md), and
[organization](shopping-slice9.md). The [historical V3 reference](history/shopping-v3-reference.md)
preserves earlier implementation context; its temporary restrictions are not
current V4 requirements.

Run the root trusted `scripts/rg-verify.ps1 pr` gate under Node 22.23.1/npm 10.9.8.
The Add item form admits one submission at a time across Enter and button clicks.
It releases that guard after validation, confirmation, or failure; uncertain batch
items stay in the input for review and are never retried automatically.
Authenticated local scripts under `web/scripts/test-shopping-*.ts` additionally
exercise HTTP, persisted outcomes, deterministic races and populated upgrades.
Their ports and local fixture requirements are explicit in each script.
See [local production-build configuration](../web/tests/LOCAL_AUTH_BROWSER.md).
Slice 10's exact scenario ledger and independent-review handoff are retained in
`.codex-artifacts/slice10/`. Local verification does not authorize deployment or
establish hosted health. Foundation acceptance requires independent review.

## Shopping presentation

Initialized Shopping uses a flat purchase list with a desktop section rail and
mobile sticky add/jump controls. Single and category checkoffs show checkmarks
without moving rows or collapsing an aisle. Check remaining acts only on eligible
unchecked rows, including when just one remains. The explicit Hide done action
hides a snapshot of settled checks; later checkoffs stay in place. Shopping uses
the same desktop sidebar, mobile header,
and bottom navigation as Dashboard, Recipes, Planner, and Pantry. The section
rail and sticky add/jump controls belong to Shopping content inside that shell.

Single and comma-separated additions retain synchronous submission protection.
Details accepts a precise manual amount/unit for one item; batch quantities are
rejected rather than ambiguously applied. Manual amounts remain extra demand.
Sections use remembered placement and can be changed with Organize. Failed or
uncertain batches retain unresolved names and command identity for safe retry.

Each ingredient name opens a source dialog containing captured recipe occurrences
and manual contributions, including contributions outside the displayed bucket.
Manual editing, removal, legacy meaning and placement recovery retain existing
revision checks. Recipes in list opens selection/yield controls and includes
hidden-only selections. Dormant placement evidence remains above the workspace.

Shared purchase/source presentation renders authoritative store quantities,
separate estimate labels and source counts. Source dialogs retain exact authored
wording and mixed known/unknown requirements. Copy uses the same purchase rules.
No document contracts or migrations changed.

Bulk check Undo captures the acknowledged coverage versions for newly checked
rows and submits their conditional inverse through the existing command protocol.
Intervening acknowledgements reject that Undo. Clear and organization retain their
existing conditional inverses. Rapid opposing taps can encounter the existing
stale-coverage conflict; the UI reports it and a fresh tap uses current evidence.

## Dashboard and Planner partial source selections

Recipe cards and detail now use the same `ShoppingSelectionDialog`. Saved yield
and ingredient subsets override caller defaults; fresh detail selections use
viewed yield and fresh cards use original yield. Groups, preparation, alternatives,
counts and Select/Deselect all are presentation over canonical global ordinals.
Failed submission preserves the open draft; stale content requires reopening
against refreshed source data. The command owner and recovery contracts are unchanged.

Authoritative recipe commands accept optional `sourceSelections`: recipe identity,
snapshot revision, selected yield and original ingredient ordinals. Both legacy
V3 and initialized V4 planners rebuild the contribution from the owner recipe and
compare it with the submitted entry. V4 retains original source occurrence
identity and coverage requirements. Extra selections, stale snapshots and forged
amounts fail closed. Reopening, re-adding, changing yield and Undo retain a saved
subset rather than expanding it to the whole recipe. Shared check intents pass
the inspected coverage and revision for each acknowledgement, including retries
and rapid reversals; stale evidence still rejects at admission.


## Ingredient review defaults

Recipe-list actions, recipe detail, Planner (individual and weekly), and Dashboard
reuse `ShoppingSelectionDialog`. A fresh review waits for Shopping preferences
and Pantry, then leaves optional, Pantry-matched, and excluded occurrences
unchecked with visible reasons. Canonical recipes have no optional boolean:
review recognizes an explicit `optional` modifier, a section beginning with
`Optional`, or a section ending with `(optional)`. Garnish/serving wording alone
does not imply optional. Pantry and exclusions use Shopping's canonical resolver
and classification, including its exact controlled alternatives/family policy.
When that yields no match, review also recognizes a narrow set of preparation
notes, spice forms, salt variants and source-confirmed spelling corrections.
For legacy free-text choices, a stocked alternative such as tahini is a hint
and leaves the primary ingredient selectable by default. These fallbacks only
affect the review. Purchase keys, saved selections and aggregation stay intact.

The loaded defaults are frozen for a live review. Background loading or errors
cannot reset choices; cancel writes nothing. Servings only change scale, never
selected source ordinals. Safely recovered saved choices take precedence over
fresh defaults on reopening; changed/ambiguous sources show a notice and fresh
defaults. Single-recipe reviews support direct yield entry and one-step changes.
Reset restores both the opening yield and the original selection. Add or Update
counts selected source occurrences. Clearing every checkbox disables submission
and never removes a saved contribution. Weekly reviews keep the By aisle and
By recipe views and count selected occurrences across enabled recipes.

Authoritative command planning reconstructs the selected source subset before
applying explicit inclusion through existing trip/row visibility. Reviewed items
remain buyable even when Pantry or exclusion rules match; global preferences
stay unchanged. Purchase rows share visibility across recipe/manual contributions
under the existing Shopping model, so inclusion also makes merged requirements
buyable for the current trip. Legacy callers without a reviewed selection retain
automatic Pantry/exclusion classification. No recipe or database schema changed.
