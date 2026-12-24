# Stage 5 release candidate review

**HOLD RELEASE** · 23 December 2026

Use the pinned `codex/ship` commit for migration 035 and the app. Use `922b6aad75bf28782961547ebe7c8ee98c9305c4` only for migration 034. The final head retains the immutable cooking identities and live restore checks from `250888d` and the 035 deployment manifest and recovery CI selection from `5a1136d`. Neither earlier candidate should ship. Bind evidence to the exact final SHA and tree with PowerShell commands `git rev-parse HEAD` and `git rev-parse 'HEAD^{tree}'`.

## Findings

| Finding | Reproduction and correction | Verification |
| --- | --- | --- |
| RG4-01 | The download validator rejected an owned leftover assignment. Keep raw Planner fields and evaluate restore eligibility per record using the available owner recipes. | A native snapshot with historical week and template failed the original reader and passed the corrected client with both mappings intact. Missing references and incompatible records appear as skipped conflicts. |
| RG4-02 | An imported token 3 survived initialization at revision 1. After uncheck and recheck the old planner applied a stale reversal. Rebase acknowledgement and selection tokens to 1, preserving purchase basis, source timestamps and independent counters. | The corrected command returns Conflict. Tests cover wrong trip, null evidence, three purchased against demand two and five, and subsequent Undo. |
| RG4-03 | 034 recreated an event after exact deletion erased the unique key. 035 retains owner-scoped deleted operation IDs and rejects replay with RG001. The client asks whether to retry or record a separate meal. Archive preview excludes retired operations. | The [SQL regression](../supabase/verification/cook_undo.sql) raised “undone event resurrected” on 034 and passed on 035. Parallel calls both returned ID 2. Delayed replay failed as intended, the second owner saw no receipts and legacy inserts worked. Hook tests cover lost responses, abandonment and terminal cleanup. |
| RG4-04 | The v2 reader ignored top-level durations. Use bounded ISO hours/minutes when extension keys are absent. | Original reader lost times. The corrected reader passed output from baseline bb68231 and current fixtures, including explicit null, malformed duration rejection and structured sections. |
| RG4-05 | The original backup dispatch threw unsupported migration for 034. Added separate guarded definitions and read-only preflights for 034 and 035. | Both preflights passed on synthetic predecessors. Focused PowerShell checks verified exact ledgers, mandatory restoration flags and rejection of missing journal archive markers. The controlled Windows harness passed 187 cases. Both live archive rehearsals remain outstanding. |
| RG4-06 | **ACTION REQUIRED** | Mandatory hosted and release checks below remain open. |

## Local evidence

Pinned Windows Node 22.23.1 and npm 10.9.8. The initial three application regressions failed with 23 other tests passing. The corrected working tree passed 72 tests in eight files, type checking, full lint, production build, migration references and checksums through 035, artifact and E2E hygiene, suppression and skip checks, recipe identity, cycles and whitespace. The first migration reference run failed because 035 was untracked. Git intent-to-add made the new file visible to the checker. No contents were staged. Local logs are under `.codex-artifacts/stage5`.

Native PostgreSQL exercised 001–035, using synthetic roles, Auth and Storage stand-ins and omitting platform extensions. Both isolated servers were stopped. This evidence covers SQL behavior only. No additional material defect was confirmed. One consequence of terminal Undo is that a stale archive cannot restore a retired operation. A concurrent Undo after preview can still abort a row import safely.

## Release gates and recovery

- **BLOCKED for production migration.** After doctor, read-only Supabase inventory and ledger checks identified Recipe Genie production with exactly 001–033. No migration was rewritten. The isolated worktree lacks the local link. Exact target, commit-bound guarded preflight, production data checks, verified archive and disposable restore are outstanding for each step. Follow the [recovery policy](../scripts/database/README.md#cookbook-and-undo-recovery) for 034, then repeat against 034 for 035. Retain the previous client until both steps pass compatibility checks. Roll the app back first under separate authorization and preserve new data for forward repair.
- **ACTION REQUIRED for hosted qualification.** No expressly authorized non-production project was found. Follow the [controlled qualification procedure](stage-5-qualification.md). Verify Auth and session changes, PostgREST schema cache, RPC returns and generated types, deployed grants, RLS, Storage, cross-owner denial, concurrent import and legacy client writes.
- **ACTION REQUIRED for browser and device acceptance.** Check persisted create, edit, scale, import/export, Planner selection, Shopping partial, bulk, aisle and Undo, interruption, reload, second device, cook retry and feedback. PR79 remains FAIL under Aaron’s maintenance-only merge waiver. Requalify Chromium locator ambiguity and unresolved WebKit cases. Record physical iPhone Safari scrolling, neighboring taps, recovery, timer background return and double completion with Undo.
- **ACTION REQUIRED for identity and CI.** Remote CI and independent review remain outstanding. See local receipts for checks on the review commit. No release was attempted.

RG4-07 through RG4-10 remain [deferred in the roadmap](stage-3-roadmap.md#stage-4-follow-up-deferred-beyond-stage-5).
