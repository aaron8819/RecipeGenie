# Parallel pilot handoff

## Private preview

Use the exact private deployment link supplied directly to the owner. Vercel may ask you to sign in first. Then use your usual Recipe Genie email and password. Enter an authenticator code if prompted. Sessions last up to an hour. Sign out on shared devices.

This stage is read-only. Browse and filter recipes, scale supported quantities, tap a step to keep your place, revisit cooking days in Kitchen Journal, inspect the week and view your saved shopping trip and Pantry. Fixed quantities retain their original wording. Use V1 for all changes and refresh V2 to see them. Planner dates follow America/Chicago.

Choose Feedback in the recipe box. Copy your note here or save a text file before closing. Nothing is sent automatically. Include what you were doing, what happened and what you expected. Omit personal data.

For immediate fallback, sign out of V2 and return to your existing V1 bookmark. To suspend access, the project owner can pause only the separate V2 pilot project in Vercel. Environment changes alone do not disable existing deployments.

## Engineering state

Branch codex/genie-v2 started at 9d370e3. The original worktree has a separate owner edit to AGENTS.md, the prototype and an unapplied 034 migration. Leave these intact. The preserved V2 baseline is 786a7c7. See the [compatibility matrix](compatibility-matrix.md) for evidence and gaps.

Deploy web-v2 independently with Node 22 and Vercel Authentication. Keep the project disconnected from Git and V1 aliases. Only the exact generated HTTPS preview host is accepted. Preview-only sensitive settings are RG_V2_SOURCE set to hosted-readonly, RG_V2_PROJECT_REF, RG_V2_OWNER, RG_V2_OWNER_EMAIL, RG_V2_PUBLISHABLE_KEY and RG_V2_COOKIE_KEY (32 random bytes in hex). Never set local fixture inputs. No service key is needed. The first project build was classified as production by Vercel and has no kitchen access.

Use the [README checks](README.md#checks) and run the simulated connection suite with npm.cmd --prefix ../web-v2 run e2e -- --config playwright.rehearsal.config.ts from web after building. Keep port 3107 exclusive. GitHub's V1 checks do not qualify V2. Verify exact deployment identity, the Vercel gate and authenticated behavior separately.

## Qualification and recovery

Owner waiver on 2026-12-13 — “Let’s waive the backup”. No backup or restore verification. The existing backup gate expects a predecessor ledger and cannot qualify the current 033 state. No production migration, policy change, restore or personal record replacement is authorized.

The account-scoped compatibility probe ran in memory. It found stale assignments outside plan membership and a recipe without instructions. Reads now preserve the actual membership and allow ingredients-only viewing. Recheck owner access through a real preview session, including logout, reconnect, refresh and a denied second account using synthetic tests. Never record live browser traces or private contents.

Hosted writes are disabled. Before each write domain, require verified identity and a safe reversal specific to the isolated test record. Compare both clients after refresh, exercise a stale submission and verify cleanup by exact identity. Do not use the only active trip or an occupied week for destructive tests. Keep unsupported paths in V1. A timeout requires rereading state before any retry. Stop and suspend V2 on unexpected changes. V1 uses the same data and cannot undo corruption by switching apps.

## Seven-day evaluation and transition

Start the clock only after qualified write access is delivered. During the week try planning and moving meals, shopping on a phone, adjusting servings, cooking and reviewing history. Record each fallback, duplicate, lost change and confusing interaction. At day seven compare completion, effort and confidence with V1. Prioritize data integrity and access failures first, blocked tasks second, polish third.

Recommend promotion only after regressions are resolved, both directions are verified and the owner prefers V2. Obtain explicit approval for promotion. Retain V1 and its deployment configuration, verify a fresh recovery point, test the intended production host and authentication configuration separately and check the candidate revision. Keep rollback to V1 available under separate approval. A code rollback cannot revert shared data.
