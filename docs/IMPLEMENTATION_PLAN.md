# Delivery gates

## Architecture

- Static Next route composes a client-owned tracker with no private build-time data.
- Domain, data and presentation boundaries pass the Starter import checker.
- Firestore stores object documents; no runtime HTML or JSON payload insertion exists.
- Authentication changes and unmount invalidate listeners and outstanding results.
- Source data is read-only to clients; owner-only status changes use compare-and-set.

## Validation

- `npm run check`: typecheck, lint, formatting, tests, production build.
- `npm run docs:check`: links, ownership and cross-document claims.
- `npm run test:e2e`: synthetic production-server sign-in shell and configuration failures.
- Review decoded live schema and field/count parity independently of test fixtures.
- Verify deployed public shell and sign-in handoff. Completed owner login and multi-device
  authenticated interaction must be reported separately if not exercised.

## Migration sequence

1. Pause scheduled writes while changing schema; inspect and validate the legacy source.
2. `node scripts/migrate-board.mjs` performs a read-only dry run.
3. `node scripts/migrate-board.mjs --apply` backs up root/status documents privately under
   `.migration-backups/`, atomically creates source object documents and schema metadata,
   checks every migrated field/count, and verifies status documents were not changed.
   Existing target documents cause the atomic write to fail rather than overwrite them.
4. Deploy compiled owner-only rules and the validated production bundle.
5. Validate live objects through runtime decoders and verify the new runtime path.
6. `node scripts/migrate-board.mjs --finalize` removes the legacy root payload with an
   update-time precondition, retaining metadata. Only do this after new-schema verification.
7. Update/resume the existing scheduled check against the documented collections.

The private backup is never part of `out` or source control. A rollback requires an explicit
administrative restore of its root document and the previous Hosting release; preserve
current status documents and do not reset progress from the backup. No automatic rollback
that could overwrite concurrent changes is supplied. Apply is idempotent after schema 2;
finalize is separately repeatable. Neither deletes jobs or existing status documents.

## Scanner expansion sequence — 2026-12-21

The revised sequence supersedes starting with a unified scan alone. Deliver separate
reviewable changes in this order; candidate code is not proof of production coverage.

1. **Per-source diagnostics (this candidate).** Attribute fetch/parse failures, matching
   exclusions, duplicates, deferred work, application checks and confirmed writes. Keep
   existing matching, rotation and Firestore report schema. See the diagnostic contract in
   [ARCHITECTURE](ARCHITECTURE.md#scanner-diagnostics).
2. **Unified scanner and source registry.** Distinguish connected adapters from candidates;
   scan every connected source in each existing :15/:45 slot. Add no-write execution,
   bounded concurrency and a run budget. Compare unified and A–D results on identical
   inputs; two live no-write runs must account for all 12 existing connections before
   deployment. Prove retry behavior after partial writes and one report per UTC slot.
3. **Matching and ranking.** Broaden to web, applied AI and integration roles alongside
   mobile and technical support. Keep QA exclusions, central-Israel or explicitly eligible
   remote locations, and verified employer/application links. Record skill gaps rather
   than inventing salary or experience evidence.
4. **First source expansion.** Validate Comeet/Matrix adapters and additional
   Greenhouse/Ashby employers end to end before counting them as active coverage.
5. **Discovery depth and memory.** Address referral depth/row budgets using measured
   diagnostics; preserve exact posting identity and manually closed records.
6. **Additional employers/platforms.** Enable only tested adapters, not registry-only URLs.
7. **Dashboard monitoring.** Expose validated source diagnostics with compatible data and
   UI contracts; log-only diagnostics are not yet dashboard monitoring.
8. **Public sector and stabilization.** Validate deadlines and eligibility, measure two
   consecutive scheduled runs, and verify the first real newly saved opening by readback.

Deployment must update the existing Cloud Run scanner package; Hosting alone cannot apply
scanner changes. Preserve the existing scheduler and identity, create-only writes, manual
closures, application history, and paused ChatGPT/Gmail scans. No synthetic production job
is required. Roll back the scanner package on duplicate writes, damaged manual status,
two missing reports or failure to meet the proposed three-minute run target; never delete
board records during rollback.
