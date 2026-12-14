# Personal kitchen connection plan

13 December 2026 · Local source review on codex/genie-v2, comparison base 9d370e3. The V2 changes are uncommitted. This updates the [Phase 08 assessment](production-readiness.md). The initial Phase 12 review was local. Phase 16 checked hosted metadata only.

**Keep using the original app for daily cooking.** The standalone frontend and disposable workflows are working. Hosted access is not ready. The first personal pilot should read existing records in place, with the original app remaining the only writer. No second project, database copy or schema change is required by the current read paths. Live session behavior and personal record compatibility remain unverified.

## Phase 16 · Hosted metadata review

13 December 2026 · **Schema compatible for a read-only pilot. Live access remains disabled.** The project name and reference matched the existing repository link and original app configuration. The comparison used catalog metadata, migration versions and service configuration. No account sign-in, kitchen content, user records, hosted changes or key values were recorded in this report.

| Check | Observed | Implication |
| --- | --- | --- |
| Schema | All 37 columns used for selection, ordering and filtering across seven tables exist and grant authenticated SELECT. The public schema is exposed. The API cap is 1,000 rows. | No missing column or schema grant identified. V2 requests pages of 200 for large lists. |
| Versions | All 33 tracked migration versions match the hosted list through 033. This comparison covers version identifiers only. | The untracked 034 cooking-event migration remains local and outside the read-only path. |
| Ownership | All seven tables require a non-null owner and have row-level security enabled. Each SELECT policy requires the signed-in ID to match the owner. Neither client role bypasses row security. | Six tables grant anonymous SELECT at table level, but their policies still require a matching user. Shopping SELECT is restricted to authenticated owners. No anonymous data access was demonstrated or attempted. |
| Writes | Authenticated users have table-level insert and update privileges on six tables, subject to policies. Shopping denies direct client insert, update and delete. | The pilot must enforce read-only behavior itself. Keep all kitchen requests on the [restricted reader](src/features/recipes/hosted-readonly.ts) and keep the original app as sole writer. |
| Auth | An enabled publishable key exists. Email sign-in is enabled, email auto-confirm is off, anonymous sign-in is disabled and the configured site uses HTTPS. The access lifetime is one hour. Refresh rotation and authenticator-app verification are enabled. | Project settings cannot establish an individual's MFA status. The rehearsal uses reauthentication on expiry and does not implement a hosted MFA challenge. |

The next rehearsal should cover an authenticator challenge, cancellation and expiry with synthetic credentials. If a challenge is required, do not open the kitchen until it succeeds. Before any live pilot, bind the approved project and owner on the server, verify HTTPS session handling and obtain explicit authorization for the intended account reads. The metadata review did not verify an actual token, user-specific visibility, JSON contents or permission behavior under a real session.

Reference material covers [API grants and row policies](https://supabase.com/docs/guides/api/securing-your-api) and [PostgREST configuration](https://supabase.com/docs/reference/api/v1-get-postgrest-service-config).

## Phase 15 · Simulated sign-in rehearsal

The [browser rehearsal](tests/connection.rehearsal.ts) runs the built app against a [Node preload](tests/mock-hosted.mjs). The [binding](src/features/recipes/rehearsal.ts) requires local read-only mode, a synthetic key and that preload. A missing preload fails closed. The service handles requests in memory and cannot forward them to a real host. The browser receives an opaque loopback cookie. No production environment switch exists.

The rehearsal checks rejected credentials, Auth outage, unexpected owner, short and revoked sessions, retry after a recipe request fails, logout followed by Back, and all saved views. An intentional 503 produces one server-side read error per engine during Retry. A successful run must still restore the intended recipe. Login verifies the owner before issuing a session and caps its lifetime at the earlier provider or token deadline. Session expiry requires a fresh login.

The rehearsal does not establish live grants, TLS or cookie behavior under HTTPS, provider logout, refresh or compatibility with personal records. Phase 16 covers the subsequent metadata review.

## Phase 14 · Hosted reader preparation

**Disconnected by design.** The [server-only reader](src/features/recipes/hosted-readonly.ts) has no live app route or default network transport. Its [tests](src/features/recipes/hosted-readonly.test.ts) supply synthetic credentials and responses. The [shared readers](src/features/recipes/account-reads.ts) also run against the disposable local fixture. These checks establish request behavior only. They do not establish hosted grants, row policies, token acceptance or record compatibility.

For a future request, construct the reader on the server with an independently approved project reference, exact HTTPS project origin, publishable key and one expected account UUID. Keep all four in trusted server configuration. Never derive the target or owner from a form, a request header or token claims. The current adapter deliberately accepts only a 20-letter project reference, the standard project domain and the authenticated audience as a single string. Validate those assumptions before enabling a real target.

- A malformed, foreign, privileged or expired token is rejected before sending it. Local claim parsing cannot grant access. The identity returned by Auth must match the expected user. Do not cache the resulting reader across requests.
- Requests use GET only, omit cookies, reject redirects, disable caching and time out. Each table read must include exactly one matching owner filter and select the owner for response validation. The adapter exports no planner mutations, shopping commands or recipe persistence. This constrains V2 requests only. It does not change database permissions.
- Keep the original kitchen as sole writer. A hosted session provider, trusted origin checks, HTTPS cookie lifecycle, sign-out and recovery behavior still need qualification. Exercise the complete sign-in and read flow with a simulated hosted service before requesting any hosted access. No credentials or project settings are needed for this rehearsal.

References include [Supabase Auth identity verification](https://supabase.com/docs/reference/javascript/auth-getuser), [JWT fields](https://supabase.com/docs/guides/auth/jwt-fields) and [API keys](https://supabase.com/docs/guides/api/api-keys).

## Phase 13 follow-up

The [local session pilot](README.md#phase-13-read-only-sessions) now enforces session expiry and logout in one server process. This supersedes the loopback logout description below for read-only mode. Hosted authentication, provider revocation, secure transport, refresh and multi-instance session handling remain unqualified.

## What changed since Phase 08

- The [package](package.json) installs independently. [Read-only mode](src/features/recipes/local.ts) uses the signed-in user's token, verifies identity, scopes reads by owner and checks returned owners. It disables app writes and reads [saved shopping trips](src/features/shopping/inventory.ts) directly. [Planner](src/features/planner/store.ts) skips migration 034 fields in this mode.
- [Historical records](src/features/recipes/historical.test.ts) and the [weekly workflow](tests/week.integration.ts) have synthetic coverage. The workflow uses one dinner per account and adjacent-week navigation. It does not simulate seven days of concurrent use.
- A simulated response cap of two hid the third recipe, Journal event and template with zero recipe skips. [Paged reads](src/lib/read-pages.ts) and the [Journal cursor](src/features/journal/reads.ts) now continue after short responses and reject repeated identities. The same probe returned three of three at both caps (2 and 200). Offset reads can still miss changes during concurrent edits. Compare counts during a quiet window and repeat any mismatch before drawing conclusions.

## Before personal access

1. **Separate the hosted session from the disposable login.** The [existing app](../web/src/lib/auth-context.tsx) uses password sign-in. The [V2 session](src/features/recipes/session.tsx) is loopback-only, sets an hour-long HTTP-only cookie, and clears it locally on logout. Changing the URL would leave refresh, revocation, host validation and secure transport unresolved. Add a distinct server-only pilot configuration with a pinned project and HTTPS origin, a public key and one verified owner UUID. Reject missing or mismatched settings. Never enable the local write allowlist in that configuration.
2. **Enforce the boundary on the server.** Use a separate secure, HTTP-only, host-only session cookie, explicit expiry and logout handling. Keep identity checks in server handlers. Allow only the necessary Auth operations and owner-filtered data GETs. Keep credentials out of responses, telemetry and browser storage. A user's token may have write privileges elsewhere. The pilot can constrain its own requests without changing permissions used by the original app. Test this with a recording local transport that refuses unexpected methods, targets and RPCs. Do not send [unfiltered fixture diagnostics](src/features/recipes/compatibility.ts) to a personal kitchen.
3. **Prove isolation before connecting.** On both browser engines test expiry during navigation, failed refresh, logout, stale tabs, browser Back, simultaneous accounts, wrong owner and network loss. Check private response caching and that no old kitchen appears even briefly. The [Journal endpoint](src/app/recipes/journal/route.ts) already checks the kitchen header and sets private no-store. Verify equivalent behavior across rendered pages. Extend the [CSP matcher](src/proxy.ts) to the sample Today route before exposing it publicly.
4. **After explicit authorization for the hosted read**, confirm the intended project, signed-in owner and available read columns. Compare counts for recipes, history, plans, templates, pantry, shopping and settings, then check several known recipes, historical dates, week boundaries and saved amounts alongside the original. Keep the comparison private and record counts only. Stop on foreign data, unexplained omissions, unexpected writes or a target mismatch. End the pilot by signing out and disabling its access. Confirm the original app still works.

## Before replacing the original

| Area | Remaining work and evidence needed |
| --- | --- |
| Recipes | [Mapping](src/features/recipes/row.ts) uses placeholder photos and integer yield bases. [Saving](src/features/recipes/payload.ts) restricts package and yield metadata. Prove untouched fields survive edits and resolve every skipped record. Decide how to retain [import](../web/src/app/api/recipe-import) and [sharing](../web/src/app/api/recipe-shares) before retiring the original. |
| Planner and Journal | [Today](src/app/today/page.tsx) is sample-only. Cooking and Undo require the [034 contract](../supabase/migrations/034_planned_cook_events.sql). Qualify stale saves, duplicate submissions and recovery on disposable data before any migration decision. |
| Shopping and Pantry | The writable fixture uses a local command service. Establish a maintained server implementation compatible with the [original command boundary](../web/src/app/api/shopping). Test overlapping devices, retries and interrupted trips. Preserve owner checks and avoid direct Shopping writes. |
| Release | [CI](../.github/workflows/ci.yml) targets web. V2 needs a reviewed source revision, independent build checks and an isolated preview with a tested way to disable access. Establish recovery evidence before authorizing each write domain. No release or migration is authorized by this plan. |

**First implementation step** — Exercise the proposed read-only session and transport against the two disposable accounts, including expiry, stale tabs and denial of all kitchen mutations. Keep hosted connectivity disabled.
