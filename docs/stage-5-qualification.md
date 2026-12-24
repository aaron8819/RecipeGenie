# Controlled qualification on the existing project

**HOLD.** Each operational stage needs separate approval. Account isolation depends on RLS. Schema, triggers, capacity and Auth configuration remain shared.

## Before changing production

1. Independently review the candidate SHA and local evidence. Required CI remains mandatory. Do not trigger workflows requiring prohibited containers or added expense. Resolve any resulting CI gap before release. Verify deployment automation cannot promote a merge or apply both migrations unattended.
2. Under read-only authorization verify the deployed client SHA, alias and rollback availability. Follow the [workflow](developer-workflow.md) and [database runbook](../scripts/database/README.md#cookbook-and-undo-recovery). Reconfirm independent target link, endpoint, SQL hashes, ledger 001–033, predecessor and data checks. Check journal size and active writers. Agree on a quiet window with writes suspended. Index creation can block writes. Stop on drift, contention or unexpected traffic.
3. Separately authorize a fresh protected logical backup and a disposable restore of that unchanged archive to an isolated compatible native Windows target. Verify hashes, ledger, row counts, constraints, grants, RLS, functions and journal identity behavior. Retain commit-bound evidence. Account separately for Auth and Storage. If managed dependencies cannot be faithfully restored, stop before migration. No production restore drill, synthetic substitutes, ignored errors or 033 exception.
4. Plan two dedicated synthetic identities A and B. Require explicit authorization for creation and all test writes. Use existing approved sign-in paths and separate profiles. No public registration changes, new redirects, shared recipes, real records or elevated test credentials. Verify expected owner IDs before writes. Capture deployed-client baseline behavior after authorization.

## Production-only checkpoints

- **034 only.** Retain the deployed client. Verify exact ledger, PostgREST visibility, grants, anonymous denial and legacy recipe, Planner and journal writes. Hold the new app back. Undo replay remains unsafe until 035.
- **035 only.** Before authorizing it, repeat the guarded preflight, fresh backup and verified restoration against 001–034. Afterward confirm ledger 001–035, schema cache, type parity, RPC returns, trigger, private receipts, owner isolation and continued old-client writes. Stop on unexpected permissions, errors or lock waits.
- **Restricted acceptance.** Separately approve an owner-only production build on a trusted origin already allowed by Auth, or a protected no-cost preview. Verify SHA and backend. Keep the public alias unchanged. If no safe origin exists, hold. Only ordinary app actions and authorized user-scoped probes are permitted. The [Playwright contract](../web/tests/E2E_CREDENTIALS.md) permits read-only production smoke only. Never relabel production, reset fixtures or run a service-role harness.

## Acceptance before promotion

1. Verify sign-in, sign-out, account switching, Storage and anonymous denial. B cannot read A’s synthetic records or receipts, import A’s archive or modify A’s data. Use synthetic IDs only. Verify all outcomes in fresh sessions.
2. A creates, imports, edits, scales and exports fractional recipes with source and timing. Check historical plans, concurrent import, stale edits and Planner coverage. Restore Shopping into an empty account trip. In two A sessions test partial purchases, surplus, bulk, aisle changes and Undo. Uncheck and recheck, then require stale reversal rejection. Interrupt a write and reconcile after reload.
3. Retry an uncertain cook, undo its exact event, replay from another session and verify absence. Record a distinct meal and feedback. On physical iPhone Safari record device and iOS, rapid taps and scrolling in both modes, interrupted reload, timer background return and double completion with Undo.
4. Retain sanitized results bound to SHA and ledger. PR79 Chromium ambiguity and WebKit failures remain FAIL until genuinely requalified. Manual results cannot clear automated gates. Hold for an explicit owner decision if required tests cannot run safely.

## Promotion and recovery

After independent approval, CI and acceptance, obtain separate promotion authorization. Run the repository release verifier first after merge or deployment, then read-only smoke and observe errors and lock waits before broader use. Stop on any failed checkpoint. Restrict candidate access, preserve evidence and seek approval for app rollback. Shared triggers and RPCs survive app rollback. Stop writes on database faults and review forward repair. Never discard new data or restore over later writes without a separate recovery decision. Clean up only recorded synthetic data under explicit authorization.
