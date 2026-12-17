# Recipes Domain Reference

> Slice 6 supersedes legacy Shopping write paths described below. See [Shopping command boundary](../docs/shopping-slice6.md) for the current service-only commit, receipts, writer fence and rollout constraints. Historical sections retain their original migration context.

Use this doc when working on recipe CRUD, recipe detail, the recipe form
dialog, text or URL import, recipe images, tags/categories, or recipe sharing.

This is a domain reference. Canonical project-wide boundaries live in [`./ARCHITECTURE_GUARDRAILS.md`](./ARCHITECTURE_GUARDRAILS.md).

## Current State

- The recipe dialog presentation extraction wave is complete.
- `recipe-dialog.tsx` still owns form/dialog orchestration, import parsing flow, and submit sequencing.
- `recipe-list.tsx` still owns recipe browsing orchestration, including
  search/filter state and mobile-vs-desktop toolbar structure.
- Recipe persistence uses ordered `ingredient_sections` and
  `instruction_sections` as its only structure authority. Times, notes, and
  authored yield metadata remain separate first-class fields.
- Section and item order are authoritative. Labels are `string | null`, may
  repeat, and are never encoded on canonical ingredient objects.
- Migration `017_remove_legacy_recipe_structure.sql` removes the physical
  `ingredients`, `instructions`, and `instruction_groups` columns. Canonical
  sections are the only persisted recipe structure.
- `/recipes/[id]` is the canonical, query-backed full-page detail route.
  Dashboard, Recipes, Planner, and Shopping all navigate to the same detail component.
- Recipe detail is action-complete for common follow-up actions:
  - favorite toggle
  - add to plan
  - add to shopping
  - mark made
  - share/edit/delete
  - serving adjustment and plain-text Copy
- Yield adjustment scales displayed quantities locally with exact rational
  arithmetic and never mutates the stored recipe. The selected yield is also
  used when adding that recipe to Shopping. The yield controls support 1–100.
- More contains Edit recipe, Copy recipe, Share, Recipe details, the optional
  checklist, Mark made and Delete recipe. Checklist state is local to the
  open recipe and shared with the cooking guide.
- Desktop shows ingredient and instruction columns together. Mobile shows
  the chosen section and keeps the cooking action within reach. Printing
  includes both sections. Alternatives remain on a separate line.
- Section links move focus without adding history entries. Notes expands
  when selected. Desktop highlights the section at the reading position.
  Tap a step to keep your place and start a new cooking session there.
  A saved session resumes its step, servings and timers in the same browser tab.
  The guide uses the same scaled inline quantities as Instructions. A quantity
  labeled Total is for the recipe, not a direction to use it all in that step.
  Recipe detail can interpret citrus counts, optional upper bounds and
  corroborated legacy ranges for display without rewriting saved ingredients.
  Recipe detail and Add to Shopping share range recovery. For legacy numeric
  rows, the source must agree with the item and unit, and the stored value
  must be an endpoint or midpoint. A range embedded in the unit must agree
  on both endpoints and use the lower bound as the stored amount.
  Structured quantities take precedence. A different exact amount in a
  matching original line triggers a review note beside the ingredient.
  The saved amount still scales, including exact repeating kitchen fractions.
  Reading views and copied recipes omit a modifier that exactly repeats
  the full range and unit. This leaves stored modifiers and shopping keys intact.
  Inline quantities can cover a named pair of alternatives separated by a slash.
  For a measured starting range, later optional seasoning suggestions in the
  same step do not repeat the quantity.
  Whole-batch shaping counts scale for integral counts per serving. Ranges
  retain whole pieces within the scaled interval. Explicit egg parts and measured
  sauce portions can appear in the guide without creating ingredient rows.
  Quick pickles use their own component when available. Shared seasoning
  qualifiers such as “salt and pepper to taste” suppress inferred doses.
  Per-serving instructions, equipment, times and temperatures
  stay fixed. Approximate amounts use ≈ and a 2% relative rounding limit.
  Return to Recipe to pause navigation while timers continue. Timers use
  on-screen countdowns and do not schedule system alarms. Screen wake lock
  depends on browser support and permission. All steps → End session clears
  progress without recording a meal. Mark made uses the usual history and Undo flow.
- Dialogs return focus to the initiating control. Edit, Share and Delete
  return to More, including after the editor refreshes the recipe.
- Missing or broken photos leave the cooking content available. Photo links
  expose the original image. Copy includes selected yield, displayed quantities,
  ordered sections, preparation, alternatives, times and notes. Clipboard failure
  exposes selectable text and never reports success.
- The recipe image storage boundary is now explicit:
  - `getRecipeImageUrl()` is a pure helper.
  - Upload/delete behavior goes through `useRecipeImageStorage()`.

### Recipe action entry points

- Cards and detail open the shared Shopping selection dialog before writing.
  Saved yield and ingredient occurrences take precedence over caller defaults.
  A fresh card selection uses original yield; a fresh detail selection uses the
  currently viewed yield. Submission stays in the existing Shopping command owner.
- Card menus also expose Edit, Mark made, Print, and confirmed Delete. Print
  navigates to canonical detail. Detail now offers Copy; browser printing remains
  available through the browser menu and existing print styles.
  Recipe Mark made/Undo uses global history and never toggles weekly cooked flags.
- Card dialogs return focus to the originating menu or its replacement after
  editing. If deletion/filtering removes that card, focus returns to Recipes.
- The selector retains section labels, repeated occurrences, preparation and
  alternatives, exact quantities, selection counts, and Select/Deselect all.
  Selection identities and saved-selection recovery remain helper-owned.

## Key Files

| File | Responsibility |
|------|----------------|
| `web/src/app/(authenticated)/recipes/[id]/page.tsx` | Canonical recipe-detail route. |
| `web/src/components/recipes/recipe-list.tsx` | Main recipe browsing, filtering, and sorting orchestration. |
| `web/src/components/recipes/recipe-dialog.tsx` | Main create/edit orchestration for manual entry and imports. |
| `web/src/components/recipes/recipe-dialog-components.tsx` | Presentation-only recipe dialog sections extracted from the main dialog. |
| `web/src/components/recipes/recipe-detail-page.tsx` | Shared responsive detail experience, query states, and follow-up actions. |
| `web/src/lib/recipe-detail-navigation.ts` | Safe canonical-route and history-return helpers. |
| `web/src/components/recipes/share-recipe-dialog.tsx` | Share a recipe with another user. |
| `web/src/components/recipes/shared-recipes-inbox.tsx` | Inbox and sent-share status views. |
| `web/src/hooks/use-recipes.ts` | Recipe CRUD, categories, and tag operations. |
| `web/src/hooks/use-recipe-import.ts` | URL import state management and server round-trip coordination. |
| `web/src/hooks/use-recipe-shares.ts` | Share lifecycle data access and mutations. |
| `web/src/hooks/use-recipe-image-storage.ts` | Upload/delete boundary for Supabase-backed recipe image storage. |
| `web/src/lib/recipe-parser.ts` | Plain-text recipe parsing. |
| `web/src/lib/recipe-quantity.ts` | Canonical exact quantity/yield parsing, legacy adaptation, scaling, and display formatting. |
| `web/src/lib/recipe-structure.ts` | Canonical structure validation, editor-boundary conversion, and ordered flattening for explicit consumers. |
| `web/src/lib/recipe-url-parser.ts` | Server-side URL fetch and recipe extraction. |
| `web/src/lib/supabase/storage.ts` | Storage helpers including pure `getRecipeImageUrl()`. |

## Boundaries

- Components must not call Supabase directly.
- Hooks own recipe reads, writes, and mutations.
- Parser/export/storage helper modules stay free of React concerns.
- Components and selectors may call `getRecipeImageUrl()` because it is a pure URL helper.
- Components should not start calling storage upload/delete functions directly.

## Important Behaviors

### Tag filtering

- OR-style multi-tag filtering is pushed to the database through the `filter_recipes_by_tags` RPC.
- Additional category/search/favorites filtering may still be applied after the RPC result returns.

### Recipe browsing UX

- Recipe search matches all words across name, category, tags, ingredients and alternatives, ignoring accents and case. Search runs on the owner-scoped cached collection. Paging uses name and UUID for deterministic ordering.
- The collection uses compact search, filter and sort controls, with category,
  OR tags and favorites in the Filters popover. Shared recipes, Export and
  Settings remain available in the named Collection actions menu on all widths.
- Cards keep full titles, equal photo/fallback frames, authored yield and
  optional timing/tag metadata. Favorite and the existing Shopping/Plan/Share
  callbacks are sibling controls of the canonical detail link. Tag filtering
  remains available in the card menu. Expanded card actions and the Recipe
  Shopping selector wiring belong to later integration slices.
- Mobile defaults to list view; its optional grid keeps two columns with full
  title wrapping. Desktop uses four columns at 1360px and above. Styles are
  scoped in `recipe-collection.css`; the shared authenticated shell is unchanged.
- Recipe read errors expose Retry and keep cached cards available. Clearing
  filters cancels the pending search update so stale filters cannot reappear.

### Recipe detail navigation

- Recipe detail always uses `/recipes/[id]`; do not add source-specific detail
  components or intercepting modal routes.
- Cross-feature links may include only the bounded `from=recipes|planner|shopping`
  source hint. Known sources return through browser history with an accurate
  label; direct, shared, missing, or invalid sources replace to `/recipes`.
- Search, category, tags, favorites, sort, and view mode are canonical query
  parameters on `/recipes`. Parser helpers validate values and fall back safely;
  interactions update the URL so Back, Forward, refresh, and copied links work.
- Recipe navigation does not depend on local storage, session storage, cookies,
  opaque origin tokens, or a remembered active screen.
- Mobile Ingredients, Instructions, and Notes controls are anchor navigation.
  The selected reading panel follows the URL fragment on refresh.

### Recipe images

- Upload and delete flows belong behind `useRecipeImageStorage()`.
- Rendering an image URL is safe through `getRecipeImageUrl()`.
- Treat storage writes as a hook-owned concern, not a component concern.

### Imports

- Text parsing is local and deterministic.
- Text parsing accepts the existing plain-text formats plus conventional,
  section-aware Markdown. Markdown title markers are removed; category,
  servings, and recipe times are read from the preamble; ingredients,
  instructions, and notes headings are case-insensitive at any heading level;
  and nested ingredient headings become group labels.
- Imported categories are normalized to the existing category model for new
  recipes with a case-insensitive match; unknown categories retain the new
  recipe form's existing fallback. Paste-to-replace continues to preserve the
  current recipe category.
  Markdown ingredient and instruction groups become canonical sections;
  Markdown notes use the separate first-class notes array.
- Imported and manually entered quantities preserve an additive `quantityV1`
  exact/range/qualitative representation, authored unit, and fixed-package
  metadata alongside the legacy amount/unit fields. Existing rows are adapted
  at read time; there is no ingredient JSON rewrite migration.
- Authored yields such as `4 servings`, `4–5 servings`, `12 cookies`, and
  `about 1 loaf` are preserved in nullable `yield_metadata`. The legacy integer
  `servings` column remains the compatibility scaling basis.
- URL import remains server-side because it needs SSRF protection, rate limiting, and HTML/JSON-LD extraction.
- Below the desktop breakpoint, pasted-text import uses a compact input phase followed by a full-height sectioned review inside the same create dialog. The raw source, latest parsed candidate, and canonical editable draft have separate ownership; returning to the source preserves draft corrections, and applying changed source requires confirmation when the draft was corrected.
- Mobile import review reuses the Details, Ingredients, and Instructions section bodies with a sticky Back/Save footer. Desktop keeps the two-column paste preview and stacked create form.
- Entered text or URL source, a parsed candidate, and an applied or corrected draft all count as unsaved import work. Dismissal uses the shared discard confirmation, and keeping work preserves the active phase, section, values, and focus target.
- Import apply/save/reopen parity preserves canonical section boundaries,
  structured recipe times, and notes directly.
- Edit Recipe keeps Details, Ingredients, Instructions and Replace text in a
  single dialog. Ingredient amounts are on the left. The same editing controls
  support direct changes and corrections to a replacement preview.
- Replace text → Review changes → Save changes previews the normalized recipe
  at both widths. Edit a section and use Return to preview to check corrections
  before saving. Back to edit retains the pasted source. Reviewing that same
  source preserves corrections. Replacing corrected text requires confirmation.
- Replacement uses the existing parser and draft update path. It retains the
  recipe identity, favorite, history and image unless the image is edited.
  Recognized categories and explicit tags can update the draft. An unknown
  category produces a warning. Omitted instructions, notes and times remain
  in the draft. Unrepresented source content blocks
  saving until corrected; heuristic text requires explicit section headings.
  The source survives parsing errors, Back, and save failures. Clipboard read
  failure focuses the native textarea for keyboard or long-press Paste.
  Cancel, Escape and browser Back use discard protection; reload/leave prompts
  protect unsaved work. Saves keep the same update mutation and submit lock.

### Sharing

- Share acceptance creates a recipient-owned copy from the snapshot payload.
- Sharing is not a live-sync relationship between users.
- Share snapshots contain canonical sections once, plus recipe times, notes,
  yield metadata, and structured ingredient quantities. Legacy keys and `{}`
  snapshots are rejected atomically.

### Quantity and yield compatibility

- `recipe-quantity.ts` is the only scaling and quantity-formatting authority.
  Detail, Shopping, import, manual entry, and export must use it rather than
  converting through floating-point ingredient amounts.
- Valid structured quantity data wins. Legacy `amount`/`unit` and
  `originalText` are adapted only when structured data is absent or invalid.
- Display formatting is contextual: common kitchen units may convert to a more
  readable exact unit, fixed packages retain their package wording, and
  genuinely impractical quantities receive an approximation or
  hard-to-measure cue.
- Export keeps broad schema.org compatibility and includes a Recipe Genie
  extension so a Recipe Genie export/import round trip retains structured
  quantities and yield metadata.
- URL import consumes structured Recipe Genie extension fields only when the
  complete version 2 envelope has valid canonical ingredient and instruction
  sections plus valid yield metadata. The version 1 adapter is confined to
  this external import boundary. Malformed or unsupported extensions reject
  atomically and import falls back to standard schema.org fields.
- Edit hydration presents a valid structured quantity's authored text in the
  amount control. Saving continues to emit the normalized legacy amount/unit
  projection alongside unchanged authored metadata, while a deliberate amount
  edit rebuilds the affected quantity and invalidates stale original text.
- Package amount and unit edits rebuild count, qualifier, fixed size, canonical
  size unit, and package type together. An edit that no longer describes a
  package deliberately drops package metadata and becomes a coherent ordinary
  ingredient; stale `originalText` cannot overwrite the edit.
- Yield selection is prevalidated across the whole recipe. If any exact,
  ranged, or package-count quantity would exceed the persisted bound, the
  selected yield remains unchanged and Detail shows a bounded error. Shopping
  returns the same controlled error before generating or persisting any
  replacement contribution.

### Canonical recipe structure

- `Recipe.ingredientSections` and `Recipe.instructionSections` are the only
  app-facing structure fields.
- The editor owns ingredient state as ordered canonical sections. Named,
  unsectioned, and explicit duplicate same-label sections remain distinct
  through hydration, editing, and submission.
- Ingredient drag is scoped to the current section. Moving an ingredient to a
  named or unsectioned section is an explicit row action, so visual order and
  persisted membership cannot silently diverge.
- Structured alternatives remain separate from the primary ingredient and are
  always visible and editable in the ingredient row when present. Primary and
  alternative semantic edits clear stale authored text before submission.
- Detail and print render sections directly. Serving changes scale ingredient
  quantities without changing section boundaries.
- Shopping flattens ingredient sections exactly once at its aggregation
  boundary, preserving global item ordinals. Schema.org export similarly
  derives flat strings/`HowToSection` objects only at the external boundary.
- Historical SQL migrations and their verification fixtures retain the
  deterministic cutover evidence. Runtime legacy conversion remains only in
  the external Recipe Genie version 1 import adapter.

The aggregate-only structural preflight lives at
`supabase/verification/canonical_recipe_structure_preflight.sql`. Its default
path requires the exact Recipe Genie production project reference and migration
ledger through `015`, sets both the session default and transaction read-only,
and always rolls back. For dependency-free local validation against any
PostgreSQL 16 instance, pass
`-v canonical_recipe_structure_fixture_mode=1`; also pass
`-v canonical_recipe_structure_fixture_failure=1` to prove the conflict path
exits nonzero. Production reruns still require repository authorization and
must never use fixture mode.

Slice B and the separately reviewed Slice C cleanup are implemented. Migration
`017_remove_legacy_recipe_structure.sql` removes the frozen columns and
migration-only database converters; runtime models and generated types expose
only canonical sections. Flat Schema.org/version 1 input, export, Shopping, and
derived validation projections remain explicit non-persistence boundaries.

### Dialog discard protection

- Unsaved-change discard confirmation applies to both create mode and edit mode.
- Edit-mode dirty detection compares current form values against the loaded recipe snapshot rather than using create-mode heuristics.

## Intentionally Not Being Refactored Further

- The remaining size of `recipe-dialog.tsx` is mostly justified orchestration.
- Do not split it further unless a new pure helper seam or a real boundary violation appears.

## Verification

Run from `web/`:

```bash
npm run test -- --run src/lib/__tests__/recipe-parser.test.ts
npm run test -- --run src/components/recipes/__tests__/recipe-dialog-helpers.test.ts
npm run verify:recipe-import
npx playwright test recipes.spec.ts --project=chromium
npm run test:e2e:inspect
```

Use `verify:recipe-import` when parser, import-dialog, recipe persistence, or
paste-to-replace behavior changes. Parser and dialog unit tests validate the
form-boundary contract; the focused verifier additionally exercises the real
authenticated browser mutations, persisted local rows, refresh/reopen path,
replacement preservation, diagnostics, and cleanup. It is intentionally not
part of the fast general `npm run verify` command.

The local inspection suite covers mobile import state transitions at 360x800,
390x844, 430x932, and 390x420, plus the preserved desktop flow at 1200x800.

Last updated: 2026-08-03

Shopping Slice 8 validates owned recipe sources inside the existing owner-locked commit boundary. Recipe deletion remains an admitted `deleteRecipe` command; direct deletion stays fenced. Frozen Shopping evidence survives recipe edits, while deletion removes the current selection and prevents later refresh/Undo from reviving it. See [Shopping Slice 8](shopping-slice8.md).

## Recipe roadmap

- Nutrition: add a verified nutrition source, explicit per-serving/yield scaling and provenance.
  Until implemented, recipe detail marks Nutrition unavailable and shows no estimated numbers.
- Related recipes: design real suggestions from the owner's accessible saved recipes, with useful
  matching criteria and permission-aware fetching. Until implemented, show only a coming-later
  placeholder; do not fabricate recipe cards or infer dietary tags.
