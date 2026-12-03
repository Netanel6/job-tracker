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
