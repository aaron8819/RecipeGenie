# Recipe Genie evolution

Use the production app in [web](../web/) as the foundation. Keep the existing URLs, kitchen data, account and visual language. Bring over individual improvements where they make a real task easier. This source review compares V1 at 995ef1c, standalone V2 at ac21e88 and the local prototype. It records design decisions and acceptance criteria. It does not certify a release.

## What changes for the cook

| Workflow | Keep from V1 | Adapt or leave behind |
| --- | --- | --- |
| Find dinner | Photo cards, remembered sort, filters, recipe shortcuts, sharing and Inbox | Standalone V2 sets account photos to null and selects its featured recipe by sample photo number. Keep real images and use the existing [Dashboard](../web/src/components/dashboard/dashboard.tsx) for today's plan. Skip a second Today screen. |
| Remember meals | Existing cooking events and recipe links | Bring V2's Kitchen Journal into Recipes. Let people select a week, see meals and distinct cooking days, then reopen a dish. Show missing recipes without hiding their history. |
| Cook | [Recipe detail](../web/src/components/recipes/recipe-detail-page.tsx), grouped instructions, print view and serving adjustments | Let a tap or keyboard press highlight one step. Keep this separate from marking a recipe made. Defer prototype timers and saved progress until there is a clear need. |
| Buy groceries | [Quick add](../web/src/lib/shopping-quick-add.ts), aisle overrides, instant checkoffs, retry drafts and corrections | Accept more pasted formats and recognize clear quantities. Preserve ambiguous names such as “2% milk”. The prototype's Store mode should simplify the existing aisle view without creating a second trip. |
| Plan and restock | [Meal planner](../web/src/components/planner/meal-planner.tsx), swaps, templates, Pantry and Undo | Preview what a substitution will change and offer an explicit review of already selected groceries. Let people choose which purchases go into Pantry. Avoid silently regenerating a trip. |
| Add or edit recipes | URL preview, imported metadata, images and [exact quantities](../web/src/lib/recipe-quantity.ts) | Reduce required typing and hide optional fields until needed. A title-only edit must preserve original ingredient wording, packages, yield, source and image. |

## Delivery order and checks

1. **Journal, active step and grocery entry.** Test a week boundary, two cooks on one day, an unavailable recipe, a failed read and account switching. Reopen the Journal after Mark made and Undo. Exercise touch, keyboard, narrow screens and print. Try pasted groceries, a duplicate, rapid submission and partial failure in both Dashboard and Shopping.
2. **Shopping and Pantry.** Try a full trip on a phone. Keep aisle order stable as checks settle, retain manual additions and corrections through a meal change, and verify recovery after an interrupted save.
3. **Recipe entry and planning.** Compare time and effort to import, edit, scale and schedule a recipe. Test a template with unassigned dishes, multiple meals on one day and a cooked meal. Verify that scale is applied once.
4. **Private pilot.** Qualify the V1-based candidate separately from the standalone preview. Keep production available. During seven days, track fallbacks, missed or duplicated actions and tasks that take more effort. Resolve data integrity and access issues first. Promotion requires the owner's decision.

## Engineering boundaries

Use the existing authenticated shell, query cache, Supabase clients and [architecture guardrails](ARCHITECTURE_GUARDRAILS.md). Keep the standalone session layer, fixture gateway and sample kitchen out of the production app. Preserve the standalone branch for reference.

Load Journal events only on demand. Scope reads by owner and date range. The planner's configurable recency window and aggregate recipe stats cannot reconstruct individual meals. Group events by the local calendar and configured week start. Keep Shopping writes behind its command service and preserve per-item pending state.

Treat event-specific Undo as separate work. [Migration 032](../supabase/migrations/032_planner_mutation_lock_order.sql) can insert another event on a repeated mark and removes the latest event for that recipe on unmark. A later independent cook could be lost. Standalone V2's local 034 RPC does not change that V1 caller. Preserve existing behavior in UI work. Before changing it, test retries and interleaved cooks against disposable data and obtain separate approval for any production migration.

## First candidate handoff

Branch codex/rg-evolution starts from 995ef1c. This is the V1-based candidate. The separate codex/genie-v2 worktree and its read-only deployment remain intact.

- In Recipes, open Kitchen Journal under the title. Pick a week, then a dish. Tapping an instruction keeps your place until you tap again or leave the recipe.
- In Shopping, tap Store mode below the title. A sticky counter tracks remaining items. Exit without changing the trip. Checkoffs remain in place until explicitly hidden.
- Type quantities or paste a grocery list on Dashboard or Shopping. Dashboard skips duplicate purchases and directs extra quantities to Shopping. Explicit Details take precedence.

The new preview inherits V1 authentication and write behavior. It is not the read-only standalone preview. Avoid live edits during review. The owner waived a new database backup. No restore rehearsal or live write qualification has taken place. A fallback to V1 shares the same data. It cannot reverse an accidental edit.

Local checks use synthetic data only. The loopback production-build browser check used a test-only HTTPS bridge and stubbed unrelated RPCs. It does not certify production writes. Review the draft PR checks separately. The pilot clock has not started.

## Next milestones

Shopping and Pantry now include quantity and aisle previews, per-recipe selection review, and bulk Pantry entry. Retain existing default aisles because changing them can duplicate saved purchases. Next come recipe entry, meal planning, the personal dashboard and cleanup. Before the pilot, dedicate a full design pass to the original prototype. Compare the same kitchen tasks side by side on phone and desktop. Carry its typography, photography, spacing and interaction details through navigation, recipes, the Journal and everyday shopping. Check keyboard focus, touch targets, contrast, loading, empty and recovery states. Keep V1 workflows that are easier to use.

Qualify the protected preview before starting the seven days. Record friction and any trips back to V1. Promotion remains an owner decision.
