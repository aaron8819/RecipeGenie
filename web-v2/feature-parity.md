# Recipe Genie replacement review after Phase 04

12 December 2026 · Compared the original app at `9d370e3` with the standalone [V2 implementation](README.md) in the same checkout. This includes the original sort and imported metadata changes in #105. The earlier design prototype receives no implementation credit.

**Keep the original as the daily app. Start with read-only account compatibility.** The sample now supports a complete trip from a scaled recipe through ingredient review, Pantry, manual extras and checkout. The remaining risk is losing meaning when an existing kitchen is opened. A plan can contain meals with no assigned date. A saved trip can contain corrections that cannot be reconstructed from the current recipes.

## What to do next

1. **Read one existing week faithfully using synthetic records first.** Exercise a Sunday-start week crossing a year boundary, two meals on Tuesday, an unassigned dish, a non-default scale, one cooked entry and a missing recipe. Show unassigned meals separately. Verify the same dates in Today, Planner and Journal, retain unresolved references and apply scale exactly once in Shopping. Keep repeated sample dishes separate. If the account format cannot identify them independently, prevent saving that change and explain why.
2. **Reconcile a saved trip.** The [compatibility reader](src/features/recipes/compatibility.ts) maps saved dates and checks selected purchase identities inside Shopping documents. It cannot establish that a trip will round-trip. Use fixtures for versions 1–4 with partial selections, corrected quantities, checked items, same-name purchases and a manual extra. Compare source identities and totals before and after a recipe revision. Never reuse positional selections against reordered ingredients. Leave unreadable documents untouched and show recovery options.
3. **Verify isolation before personal data.** Use two disposable owners in an authorized test environment. Exercise expiry, switching accounts, back navigation and paging. No sample fallback or stale content. The current cookbook cookie is scoped to /recipes. Keep other screens clearly separate until each can verify its owner. Later, test retries and stale writes through the existing Shopping commands.
4. **Finish the replacement experience before switching over.** Preserve URL preview, imported metadata, collection management, private shares and pending invitations, remembered sort and planning defaults. Keep reversible archive and contextual help. Put frequent recipe shortcuts in a compact card menu. Defer drag gestures and decorative tours. A duplicate Dashboard would add maintenance without a new task.

## Review scope

This is a local source and scenario review. No live account, production schema or service was queried. The prior browser run passed 33 of 36 checks. Both two-tab cases passed after explicitly switching tabs and the WebKit scroll case passed twice in isolation. A clean full run remains outstanding.

## Workflow inventory

“Local” means implemented in the sample kitchen. “Partial” means a user-visible part of the task is missing or behaves differently. “Missing” means no equivalent complete path in the standalone app. Each row gives the outcome to test before accepting it.

### Getting in and finding dinner

| Task | V2 today | Decision and acceptance check |
| --- | --- | --- |
| Sign up, confirm, sign in and return | Partial — loopback sign-in and cookbook reads only | Preserve account access. Verify expiry, recovery, sign-out, back navigation and switching accounts without stale private content. |
| Start on the cookbook and navigate on a phone | Local — Recipes home, Today, Planner, Shopping and Pantry | Keep Recipes as home. Make Pantry and Today reachable on a small screen. Retain keyboard focus, back links, retry and useful empty states. |
| Learn the app | Missing guided tour | Replace the mandatory reading burden with contextual first-use prompts and reopenable help. An empty kitchen should offer creation or import immediately. |
| See today, this week and outstanding groceries | Local — Today features the next uncooked meal, progress and quick groceries | Combine into a compact Today view. Open tonight’s recipe, mark cooked, adjust a meal, check an item or type milk without leaving it. Reuse the same controls and state. |
| Browse and rediscover recipes | Local — filters, ingredient search, four sorts and grid/list. Check remembered sort on a fresh visit | Preserve and improve. Opening a result and going back should restore filters, view and position. Check that a real collection can be searched without losing results. |
| Favorite a recipe | Local — card and detail toggles | Keep both toggles. A failed save must restore the old value. |
| Organize a collection | Missing collection-wide management | Preserve rename, merge and reassignment with affected counts. Keep management out of the everyday filter panel. |

### Getting food into the cookbook and cooking it

| Task | V2 today | Decision and acceptance check |
| --- | --- | --- |
| Create, edit and delete | Partial — create, edit, reversible archive and restore. Keep archive as the default | Keep one editor for manual and imported recipes. Preserve metadata, notes, source, photo references, tags, yield, ordered ingredient and instruction sections, alternatives and original wording. Confirm dirty exits and show affected plans and groceries before deletion. |
| Paste a recipe or import a URL | Partial — headed text with sections. Saving a source URL does not import it | Preserve plain text, structured Markdown and URL preview. Show uncertain fields inline. Let users fix, reorder and save on a phone. Cancel leaves the collection unchanged. |
| Replace an existing recipe | Partial — retains identity and history. Changed ingredients or yield reset affected Shopping choices | Preserve identity, history and omitted metadata. Preview changes and distinguish explicitly removed values. Refresh affected shopping contributions without dropping unrelated items or duplicating totals. |
| Read and scale while cooking | Partial — scaling, checks and sections. Verify original text and real images | Keep the checklist. Test fractions, ranges, fixed package sizes, missing quantities, unsupported text and reset. Show why an amount cannot scale. Preserve authored text and reject lossy edits. Verify real images and source links. |
| Print or copy a recipe | Partial — print and saved recipe copy. Make scaled output explicit and flag private notes before copying | Preserve clean print and copy from one menu. Check section order, current servings and absence of app controls in print. |
| Cook without planning | Local — detail action and Undo. Card shortcut absent | Add a card shortcut. Log one event and undo only that event. Two real cooks on the same day must remain distinct. |
| Review past cooking | Partial — seven-week Journal and separate authenticated reads | Keep the Journal. Ensure the same event updates Journal, most cooked, recently made and planner history exclusions. Keep unavailable recipe entries counted. Verify local midnight and configured week start. |
| Share recipes privately | Missing | Preserve email recipient, incoming accept/decline and sent status. Test recipient isolation and repeated acceptance. Keep the inbox secondary. Never discard outstanding shares. |

### Planning a realistic week

| Task | V2 today | Decision and acceptance check |
| --- | --- | --- |
| Add from a recipe, navigate weeks and assign meals | Partial — multiple meals per day. Monday start, no unassigned tray or saved week scale | Preserve multiple meals on a day, unassigned entries, week preference and Today jump. Load two dishes on Tuesday plus an unscheduled meal without overwriting any. |
| Repeat a meal | Local — repeated dishes have separate slots | Keep repeats in the sample. Require independently addressable occurrences before saving them to an account. Never collapse two dinners into one by recipe ID. |
| Move, swap, replace and remove | Local — move, swap, replace, remove and Undo with cooked protection | Preserve an explicit replacement picker as well as date exchange. Explain how to correct cooked entries without losing history. Keep touch and keyboard controls even if drag returns. |
| Generate a plan | Partial — categories, count, weekdays and recency. Choices are temporary | Preserve category selection, counts, recent-history exclusion, auto-assignment and saved defaults under optional controls. Keep occupied days intact and explain any shortfall. |
| Reuse a good week | Local — preview, apply and Undo | Keep save and load into the visible week. Preview conflicts and unavailable dishes before applying. |
| Cook and undo from a plan | Local — updates sample Journal | Keep one dated event per cooked occurrence. Undo must leave unrelated manual history alone. Do not silently change an existing shopping selection. |
| Shop one meal or a week | Partial — detail, individual meal and week review. No direct tile action | Keep direct actions from card, detail, Today and individual meals. Use one review and show partial coverage when only some ingredients are selected. |

### Shopping and Pantry

| Task | V2 today | Decision and acceptance check |
| --- | --- | --- |
| Type groceries quickly | Local — Enter, commas, paste, automatic aisles, remembered corrections and Undo | Keep the field visible in Store mode and reuse it on Today. Test unknown names, failed saves and adding more of something already listed. Offer an explicit quantity edit when a duplicate is skipped. |
| Select ingredients and servings | Local — scaled yield, individual choices, optional items and overrides | Keep saved choices, explain optional, stocked and excluded items and allow one-trip overrides. Changing servings cannot reset checks. Cancel writes nothing. |
| Combine and explain purchases | Partial — conversions, ranges and package matching. Verify existing purchase identities | Preserve compatible conversions, ranges, alternatives and distinct same-name rows. Keep estimates labeled in display and copy. Never invent an exact amount for “as needed”. |
| Maintain an active trip | Local — active trip independent of week, earlier lists kept separate | Keep an active trip independent of calendar rollover. Treat week as a source filter. Opening next week must not hide Saturday’s milk. Do not automatically combine saved weekly lists. |
| Check off, correct and restore | Local — cart, corrections, Pantry return and guarded clear | Preserve targeted corrections, completion evidence, safe clear and conditional Undo. A changed quantity reopens the affected purchase. A stale undo must not overwrite a newer edit. |
| Navigate the store | Partial — Store mode, progress, jumps and copy. Check long aisle navigation | Keep progress and copy. Check sticky access to long-list jumps and collapsible aisles. Verify one-handed use at 320 and 390 pixels, including recovery after search or route changes. |
| Match a store layout | Local — custom aisles, ordering and reset | Preserve custom aisles, ordering, reset and corrections for generated purchases. Keep organization behind one secondary action. |
| Keep staples at home | Local — searchable Pantry with multi-entry and Undo | Keep searchable grouped Pantry, multi-add, counts, remove and targeted Undo. Adding rice there must affect current and future reviews without erasing its source. |
| Exclude purchases deliberately | Local — separate skip rules, salt and pepper controls and trip overrides | Keep “already have” separate from “usually skip”. Preserve keyword rules, independent salt and black pepper family controls, exact reasons and targeted restore. Buying once must leave the rule intact. |
| Recover after interrupted saves | Partial — local stale-state checks only | Preserve owner-scoped commands, pending feedback, safe retry and conflict recovery. Test two tabs, stale versions and a dropped response after successful save. No full-document browser overwrite. |

## Design decisions to retain

- Retire the extra dialog for routine manual groceries. Keep detailed editing on the item.
- Retire duplicated Dashboard, Planner and Shopping implementations. Keep their shortcuts by sharing the underlying actions.
- Retire the need to switch into a management mode for a single correction. Keep infrequent bulk tools behind a menu.
- Retire the one-dinner-per-day sample assumption. Keep repeated dinners only where the saved data can represent each occurrence safely.
- Defer drag gestures, decorative onboarding and a separate full Dashboard page until equivalent accessible actions work. Preserve the tasks themselves.
- Keep speculative nutrition, automated recommendations and a full quantity-based inventory outside the parity release. These are product ideas, not prerequisites.

These decisions concern the interface. Preserve historical records and existing preferences.

## Evidence map

- [Original routes](../web/src/app) and [components](../web/src/components) including Dashboard, layout, auth and feature settings.
- Original behavior references for [recipes](../docs/recipes-component.md), [planner](../docs/planner-component.md), [Shopping](../docs/shopping-component.md) and [Pantry](../docs/pantry-component.md).
- [Original browser scenarios](../web/tests) including import, replacement, sharing, Pantry, partial selections, duplicate rows, mobile controls, corrections and clear/undo.
- [V2 routes](src/app), [feature implementations](src/features), [browser scenarios](tests) and [runtime limitations](README.md).
- [Earlier data compatibility review](../prototype/phase-5-1.md) for the technical follow-up. The current audit concerns user workflows.
