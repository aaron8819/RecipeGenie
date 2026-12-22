# Recipe Genie cookbook

[Current pilot handoff](pilot-handoff.md) · [Phase 16 account connection plan](account-pilot.md) · [Phase 08 production readiness](production-readiness.md) · [Phase 04 feature review](feature-parity.md)

This standalone Next.js app serves ten fictional recipes at /recipes. No environment file, login, database or external assets are needed. The frontend builds with Next, React and React DOM. The Phase 09 build installs independently of the original app.

Use Node 22 and npm 10.9.8. From the repository's web directory run the following commands.

```powershell
npm.cmd --prefix ../web-v2 ci
npm.cmd --prefix ../web-v2 run dev
```

Open http://127.0.0.1:3260/recipes. For an independent checkout, run npm directly from the copied package without the prefix. Do not run the development server while building the same directory.

## Checks

```powershell
npm.cmd --prefix ../web-v2 run lint
npm.cmd --prefix ../web-v2 run typecheck
npm.cmd --prefix ../web-v2 test
npm.cmd --prefix ../web-v2 run build
npm.cmd --prefix ../web-v2 run e2e
```

Playwright needs Chromium and WebKit installed. It starts the production build on loopback port 3261. Set RG_CAPTURE to an absolute local directory to save Chromium screenshots.

## Boundaries

- The server reads fixtures through listRecipes and getRecipe. Summaries exclude article content. The public image sheet is local sample artwork. Initial favorites, past history and the featured recipe are examples. The sample kitchen overlays local edits. Account mode keeps its own read-only server responses.
- Search and filters are shareable. Yield and prep checks are temporary. Changing yield clears checks. Reset restores the original yield and clears all checks.
- Quantity arithmetic adapts a limited set of rules from revision 9d370e3. Measures are structured, with a separate quick-add parser and limited Shopping conversions. Supported yield is 1 through 100.
- The lockfile was resolved using compatible versions from the existing repository lock graph, then installed separately. No code imports, shared installation, data credentials or runtime fallback to another app.

## Read-only kitchen preview

Open /kitchen in sample mode for Willow Kitchen, a fictional account fixed to Friday, January 1, 2027. Today, Recipes, Planner, Shopping, Pantry and Journal share one server-rendered snapshot. The [fixture](src/app/kitchen/snapshot.ts) exercises recipe mapping, a Sunday-start plan, dated Journal events and a saved trip with partial account fields. No login, personal records, browser storage or remote requests are required. The preview is unavailable in authenticated mode. Exit preview returns to the existing cookbook.

Follow the salmon to Shopping. Asparagus was purchased, olive oil is stocked and lemon juice is requested for this trip despite being stocked. The shopping list includes a manual bag of oats. The [browser check](tests/kitchen.spec.ts) covers this route separately from the editable sample kitchen. This preview does not establish database compatibility or owner isolation.

## Sample recipe box

Use Add recipe to create by hand or paste a recipe with a title and separate Ingredients and Instructions headings. Put one ingredient or step per line. Use ## for named sections. Review the parsed result before saving. The source field stores a link and never fetches it. More offers a printable view, a text copy of the saved recipe and reversible archiving. Copies include kitchen notes. Private account sharing and remote URL extraction are not enabled.

Editing or replacing from text retains the recipe ID, favorites and history. An ingredient or yield change restarts Shopping choices for the affected recipe with a notice. Other purchases and manual additions remain independent. Review meals to confirm. Archived recipes stay available through existing plan and shopping references. Mark made adds an independent local-noon cook to the Journal. Use Undo to reverse the most recent action before navigating away.

Data is local to the browser and origin. Use the same sample preview port. Browser storage is not a backup. A stale editor cannot save over a newer browser snapshot. The sample data model does not handle concurrent account edits or sync between devices.

## Local authenticated reads

The default build serves samples. The read-only pilot uses the server-only RG_V2_SOURCE value `local-readonly` and RG_V2_LOCAL_KEY containing a local publishable or legacy anon key. The app requires 127.0.0.1:3107 and the API origin is fixed to http://127.0.0.1:54321. Never supply production credentials. Missing configuration, failed reads and expired sessions do not fall back to samples in local mode.

Sign-in exchanges a disposable account password for a short-lived access token. The HTTP-only cookie is scoped to /recipes on loopback. Cookies are shared across ports on the same host, so use an isolated browser context. The disposable write mode keeps the token in that cookie and clears it locally on logout. Neither mode refreshes credentials. Each cookbook request verifies identity with Auth before sending owner-filtered GET requests with the caller's token. In `local-readonly`, kitchen writes stay disabled even if RG_V2_WRITE_OWNERS is set. Only `local` can enable the disposable write tests. The application never needs a service role or creates an account.

### Phase 15 simulated connection

After building, run the [connection rehearsal](tests/connection.rehearsal.ts) from web with port 3107 free. This uses only synthetic accounts. It needs neither an API server nor a database. The retry scenario deliberately logs one failed read per browser.

```powershell
npm.cmd --prefix ../web-v2 run e2e -- --config=playwright.rehearsal.config.ts
```

### Phase 13 read-only sessions

In `local-readonly`, the [pilot session store](src/features/recipes/pilot-session.ts) keeps the access token in server memory. The HTTP-only cookie holds a random session ID. Login replaces the previous session and logout deletes the entry. Expiry is capped at one hour or the shorter provider lifetime. A restart signs everyone out. This single-process fixture supports 32 active sessions and does not revoke provider tokens.

The [tab watcher](src/features/recipes/session-watch.tsx) hides background pages, checks the session version on return and polls visible tabs every three seconds. A changed session reopens /recipes under the current browser identity. The status endpoint checks the server session. Cookbook requests verify identity with Auth.

The [session test](tests/session.integration.ts) covers stale tabs, cookie replay after logout, account changes and cookie loss. Unit tests advance the clock through expiry. The [owner policy test](tests/owners.integration.ts) gets independent fixture credentials.

### Phase 11 weekly workflow

The [weekly integration test](tests/week.integration.ts) runs with the disposable write configuration below. It creates a uniquely named dinner in each kitchen, plans it for today, shops the ingredients, moves a quick addition to Pantry, checks a cart item and records the meal in Kitchen Journal. It checks reloads, adjacent weeks and account switches, then undoes the first cook and checks that its cart item stays checked.

Each browser leaves synthetic recipes, plan entries, groceries, pantry items and journal history in the fixture. The test does not clear existing trips. It skips in read-only mode.

### Phase 10 historical data checks

The [historical fixtures](src/features/recipes/historical.test.ts) exercise legacy fractions, qualitative amounts, package ranges, saved trips v1–v4, a 401-item pantry and weeks crossing leap day, New Year and daylight saving changes. Run the unit suite with TZ set to America/Chicago for the daylight saving cases. The simulated account-switch check below also scales a mixed fraction, resets it and reloads the recipe.

Ambiguous quantities remain visible at their original yield. An unfamiliar package version triggers review in Shopping. An unsupported trip leaves Pantry available. These synthetic cases establish reader behavior only. They do not certify every historical record or authorize a migration.

### Phase 09 read-only pilot

Recipes, Journal, Planner, Shopping and Pantry show the signed-in kitchen. Shopping reads the saved trip directly and preserves its recorded amounts and sources. It does not regenerate the list or invoke the command service. Planner skips the migration 034 cooking-event fields. A malformed recipe summary is counted and skipped. An unexpected owner fails the read.

Use the disposable integration configuration with RG_V2_WRITE_OWNERS unset to exercise both accounts. The test fixture already includes migration 034. Unit tests separately check the requests for older schemas. This mode is limited to the local gateway and disposable accounts.

After building, run the simulated account-switch test from web with both browser engines installed.

```powershell
npm.cmd --prefix ../web-v2 run e2e -- --config=playwright.auth.config.ts
```

Only that Playwright server preloads the synthetic API. It does not verify Postgres policies. Use the independent native database check below for policy enforcement.

Local limitations include generic photo placeholders, integer yields up to 100, and disabled scaling for unparsed amounts. Ingredient data for search and linked history for sorting are read server-side in pages. The list does not send recipe bodies to the browser. Validate these choices against representative data before broadening access.

## Disposable recipe writes

The [save action](src/features/recipes/persist.ts) is opt-in for the local test service. Set RG_V2_WRITE_OWNERS only on the disposable server, using comma-separated Auth UUIDs for willow-a@example.test and willow-b@example.test. Both the verified identity and the submitted kitchen must match. Leave this variable unset during read-only runs. The loopback gateway must accept recipe inserts and revision-filtered updates, plus history inserts with return=representation. The caller's access token and database row policies apply. No Shopping document is written by this action.

Create from the list. Edit, favorite and mark made from detail. Each cook is a distinct history event at local noon. After an uncertain response, check the Journal before repeating the action. The editor supports serving yields and grouped ingredients with fractions, ranges and alternatives. This subset cannot save standalone links, descriptions, item yields or new structured packages. Production editing of imported metadata remains unqualified. Account archive and Undo are outside this slice.

## Disposable meal planning

In the write-enabled local kitchen, open Meal planner or follow Plan this meal from a recipe. The account route lives at /recipes/planner within the existing recipe cookie scope. It reads the verified owner's week preference, plans, templates and recipe list. The server's local clock supplies today and the Journal date. The sample /planner remains separate.

Choose an open day or leave a recipe unscheduled. Multiple dishes can share a date. Each recipe UUID can appear once per saved week. Additions and moves preserve scale and cooked state. Template previews skip unavailable and already scheduled recipes. Applying adds only the previewed meals, without carrying over cooked flags. The current implementation has no template editing or deletion.

The local loopback gateway must permit authenticated weekly plan insert and conditional update, template insert, and the record_planned_cook RPC from migration 034. The [planner test](tests/planner.integration.ts) opts in with the same disposable owner settings and leaves its synthetic records in place. It checks next-week reuse, sign-out, account separation and Undo after an independent cook.

Schedule changes compare the saved week before writing. The single local server also serializes planner saves per owner. This does not establish distributed concurrency safety. Mark cooked is available for scheduled meals through today. Migration 034 links each new planned Journal entry to its week. Undo cook matches owner, recipe, week and exact history ID in one transaction. Earlier entries stay protected. The [rollback test](tests/planned-cook.sql) covers duplicate cooks, mismatched IDs and replay on the disposable fixture.

## Disposable Shopping and Pantry

Open /recipes/shopping in the write-enabled local kitchen. Shop this week opens the planner's selected week for review. Select an uncooked meal to review individual ingredients at the saved week scale. Exact pantry names start unchecked for new meals. Editing a saved meal restores selected ingredient positions while the recipe revision matches. A changed recipe requires fresh review. The command validates the source snapshot and requires a supported whole-number target yield.

Opening Shopping compares the saved list with the selected week. A recipe contributes once across the whole trip. The document has no source week, so cooked meals and other meals outside this week stay on the list until explicitly removed. Removing a contribution preserves independent groceries. Recheck totals when a shared purchase changes.

Finish trip asks for confirmation and uses the Shopping command with Undo required. It clears trip contents without adding items to the pantry. Undo finish survives reload and restores the previous trip while the cleared revision is still current. A stale action requires a refresh.

Enter up to 30 comma-separated groceries per submission. Each new grocery is a separate command. A partial batch may persist after a connection failure. Review the refreshed list before retrying. Pantry tracks names only. Moving a purchase to Pantry also places it in Already have for this trip. Removing a staple from inventory does not undo that trip choice.

The private local host mounts [the fixture handler](../scripts/v2-shopping-fixture.cjs) at POST /v2/shopping with a TypeScript loader using the web tsconfig. It supplies the public API key and a server-only callback for shopping_admit, shopping_command_context and shopping_commit (suffix and named arguments). Auth and PostgREST run on loopback ports 55538 and 55539. Only the two disposable accounts are supported. The handler uses the existing planner for Shopping commands. No legacy module ships in V2. Pantry reads and individual stock edits use the owner's token. A read never initializes a list. The first Shopping addition initializes older supported documents.

The [mobile integration test](tests/shopping.integration.ts) creates synthetic data and checks individual ingredient selection, changes to a planned meal, quick add, progress, trip completion and Undo, Pantry transfers, persistence and account isolation. The private host and its credentials are outside this checkout. This fixture does not qualify a hosted deployment.

## Native PostgreSQL isolation test

Run from web on Windows with PostgreSQL 17 installed. The optional first argument is a PostgreSQL bin directory. No container engine, existing database, credentials or running service is required.

```powershell
node ../web-v2/tests/native-policy.mjs
```

This repository-only test checks the expected owner policy definitions and Shopping policy transitions against the sibling supabase/migrations directory. The standalone cookbook build has no dependency on that directory. The test creates a password-protected temporary cluster on a random loopback port, runs a rolled-back test transaction, stops the server and removes its own cluster. It accepts no database URL and applies no migration.

The fixture contains only the two identity columns needed for each policy. A test auth.uid() reads a transaction-local claim. The test requires active row security for a non-owner role, then checks unfiltered reads, foreign and own IDs, deliberate foreign owner filters and absent identity on recipes, recipe_history, weekly_plans, plan_templates, pantry_items, user_config and shopping_list. It does not verify deployed policies, real JWT verification, API grants or the full schema. Before real cookbook access, verify the full Auth and PostgREST path with disposable accounts in an approved non-production environment.

## Account compatibility checks

The [read-only inspection](src/features/recipes/compatibility.ts) runs only in tests. It returns counts and status, without recipe content, identifiers or pantry names. The [synthetic scenarios](src/features/recipes/compatibility.test.ts) run with the unit suite. Missing or repeated identities, foreign rows and invalid membership fail the inspection. A short page still requires a follow-up read. Use stable disposable fixtures during pagination.

- Recipes pass through the actual detail reader. The report separates unreadable recipes from recipes that fail a trial serving change. A successful trial does not prove every yield is valid.
- Every history event counts, even if the linked recipe is missing. The planner check preserves multiple dishes per day, cooked membership and unassigned meals. It maps day offsets from the saved week date, keeps unassigned meals separate and counts weeks that start on a different weekday from the current setting. The stored scale remains separate from saved purchase amounts.
- Pantry records retain their IDs during inspection. Sunday is a valid week start. Missing settings are not automatically created.
- [Saved trip reconstruction](src/features/shopping/saved-trip.ts) reads versions 1–4 into a private diagnostic snapshot. It uses saved contributions only. Recipe IDs can flag missing links. Earlier formats group by aggregate key and apply a correction once. Version 4 uses frozen purchase identities, preserves independent purchases and omits removed rows. Version 4 compares previous purchases against buyable contributions only. Matching scalar units, exact package counts with matching sizes and identical range endpoints use rational arithmetic. Uncertain alternatives, mismatched units and older evidence require review.
- [Synthetic trip tests](src/features/shopping/saved-trip.test.ts) exercise selected fields, not full production documents. Plain matching units can be summed. Exact packages, ranges, unknown quantities and mixed locations stay separate. The [reconciliation rules](src/features/shopping/reconcile.ts) check stock, saved alternatives, exclusions and trip overrides. Manual purchases retain their explicit location. Full normalization of historical aliases, cross-unit coverage, ordering, document validation and account writes remain outside this check. Never return the private snapshot from the diagnostics endpoint or replace an unfamiliar document with defaults.

The compatibility report does not verify write permissions, sharing between accounts, deployed services or full Shopping compatibility. A passing native check and synthetic scenarios cannot replace a two-owner Auth and PostgREST run.

## Real-service integration checks

Use an isolated, disposable Supabase runtime with the cookbook schema and two existing synthetic accounts. Each account must have a readable recipe with ingredients, a history event, a plan, a template, a pantry item, a configured week start and a Shopping document with trip metadata. The test intentionally requests unfiltered pages and checks foreign owner filters. Never point it at personal accounts. The owner isolation test never creates accounts or changes cookbook rows. The separate [persistence test](tests/persistence.integration.ts) runs only when RG_V2_WRITE_OWNERS is set. It leaves a synthetic recipe and history event per successful browser run. Signing in creates Auth sessions. It expects the local app and API origins documented above and has no remote URL override.

Supply RG_V2_TEST_TARGET=disposable-loopback, RG_V2_LOCAL_KEY, RG_V2_TEST_EMAIL_A, RG_V2_TEST_PASSWORD_A, RG_V2_TEST_EMAIL_B and RG_V2_TEST_PASSWORD_B to the test process only. Use distinct addresses ending in @example.test. Avoid personal credentials and shared browser contexts.

After building the current package, run from web.

```powershell
npm.cmd --prefix ../web-v2 run e2e -- --config=playwright.integration.config.ts
```

The suite starts a fresh Next server without the mock preload. It verifies Auth identity, unfiltered and cross-owner REST reads for all seven owner tables, own and foreign detail navigation, and signed-out access in Chromium and WebKit. A configuration check or test listing alone is not a passing integration run.

## Kitchen Journal

Open Kitchen Journal beside the recipe count. Selecting a bar shows that week's cooking events, including repeated meals and unavailable recipes. The current week runs through the browser's local day. A missing week-start preference defaults to Monday. Sunday is preserved.

The sample journal uses a rolling seven-week illustration independent of the sample recipe rankings. In local authenticated mode, each Journal GET verifies the session. The expected kitchen header rejects a stale page after an account change. Only verified identity scopes database reads. History uses date and ID pagination. Recipe titles are fetched in groups of up to 50 only for the selected week. Closing discards the results.

The default browser suite covers the Journal and date rollover. The simulated account suite also verifies the Journal across account switches. Live Supabase behavior remains a separate check.

## Today and the sample meal planner

Open /today for the next uncooked meal, the day’s schedule, weekly progress and up to five remaining purchases. If there’s no meal, the suggestion skips recipes cooked in the last seven days and those already planned for this week. Quick add and cart checks use the active Shopping trip. /recipes remains the home page. These tools are available only in the sample kitchen.

In /planner, use the plus below a date or Add to plan from a recipe to schedule another meal. Each Monday-to-Sunday week supports multiple dishes per day, including repeats. Edit an uncooked meal to replace it, shop for it, swap with another uncooked entry, move it alongside existing meals or remove it. Cooking logs one event at local noon. Unmarking removes only that event. Undo requires the saved version to match.

Fill open days keeps past dates and occupied dates intact. Fine-tune suggestions by recipe category, recent cooking, maximum meals and weekdays. These filters last for the current planner session. Week templates persist locally. Applying one previews skipped, unavailable and additional meals before adding to the displayed week. Templates contain recipe IDs and weekday offsets, never cooking history. Removing a template leaves scheduled meals intact.

Existing browser plans retain their original date keys. Additional meals use a numbered suffix. The same slot identifies each occurrence in Shopping. Changes to the plan do not modify an existing Shopping selection. Sample meal entries update the local Journal and cooking rankings without writing to accounts. Keep the browser profile and port unchanged to revisit saved data. Account integration still needs configured week starts, unassigned meals, scale and support for repeated recipes in storage.

## Shopping and Pantry in the sample kitchen

Open /shopping or follow Add to shopping from a recipe. The current yield carries into review. Select meals and tap their serving summaries to adjust servings and individual ingredients. Optional ingredients default off. Changes stay in the review until Update list. A change in another tab invalidates an open review.

One active trip spans week navigation. The arrows change the source week for planner suggestions. Existing saved weekly lists remain separate and can be reopened through Saved list when more than one exists. Finish trip clears only the current trip after confirmation. Undo restores the previous version while still current on the same screen.

Type groceries and press Enter, separate them with commas or paste one per line. The field recognizes leading amounts and skips duplicate names on the buy list. Open an item to correct its aisle, or use Arrange aisles to customize the order for display and copy. Store mode adds larger controls and aisle jumps.

Open /pantry to enter staples or phrases to skip. On hand matches ingredient names without comma-separated prep details. Usually skip matches whole words or phrases. Salt and black pepper variants are independent lists of recognized names. Recipe purchases moved into Pantry from Shopping retain their individual purchase identities. Use Return to shopping list to reverse that move. A trip override can include a stocked purchase without deleting an On hand entry. Quick additions always represent an explicit purchase.

Matching recipe amounts combine using exact fractions and ranges. Conversions cover lb/oz, kg/g, l/ml and US cup/tbsp/tsp. Different package sizes stay separate. Open a purchase to see original contributions at the chosen yield. Changed quantities reopen checked purchases.

This is browser-local sample state. The same origin and browser profile are required. Review choices use positions within a sample recipe revision. Account integration will still require stable occurrence identity and the existing command boundary. No production Shopping commands, account writes or cross-device sync are involved.
