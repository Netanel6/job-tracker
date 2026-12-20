# Job Tracker project context

Private Hebrew career board, derived from WebStarter, statically exported to Firebase Hosting
at https://netanel-job-tracker.web.app. Google sign-in uses the configured firebaseapp.com
auth domain. Firebase web config is loaded from `/__/firebase/init.json`.

## Implemented architecture

The route creates injected Firebase session/board repositories. Typed domain models and
runtime decoders separate Firebase transport from a pure screen reducer, lifecycle controller
and React presentation. Rendering belongs to application code; no stored HTML is needed.
The catalog feature and copy helper remain unused Starter reference material.

Schema 2 stores individual documents in `boards/career/openings`, `applications`, `resumes`;
root metadata requires a schema version and owner email. Job discovery reports are optional. See [WEB_CONTRACT](WEB_CONTRACT.md)
for field ownership and exact status paths. Rules require the verified owner's identity.
Build output has no board data. Existing independent progress and availability documents
are retained, including Appsforce's user-reported closure on 2026-12-03.

Migration inventory: 19 openings, 45 application-history records, 4 resume references, and
2 existing status documents. Original fields were preserved; 20 blank legacy track values
were explicitly normalized to `unknown`. Links became `{label,url}` objects. A private local
backup exists under `.migration-backups/`; never publish it.

## Verification

Toolchain: Node 24.16.0, npm 11.13.0, Next 16.5.0, React 19.3.1, Firebase JS 13.4.0.
Checks and final deployment results are recorded after completion of the migration gates.
Tests cover decoding, text escaping, closure versus submission, filtering, transaction
conflicts, Strict Mode cleanup, stale results, serial writes and active effect callbacks.
Real owner Google credentials are not entered by tests; signed-in end-to-end coverage must
not be inferred from synthetic tests or administrative data verification.

Final verification on 2026-12-03: `npm run check` passed; after the additional explicit-empty
resume regression, all 15 tests passed across 5 files. Typecheck, lint and production build
also passed after the static-preview configuration cleanup. Firestore rules compiled and
were deployed with Hosting. Live schema decoders accepted all source and status documents;
the root held metadata only at migration time (no payload/markup).
A later live status update was preserved; status counts are not a fixed invariant.

Browser checks through the in-app browser verified the new production sign-in shell and
Google identifier handoff without OAuth errors, plus readable configuration failure on the
local production static server. Anonymous collection reads returned 403. Completed owner
login, authenticated multi-device interaction and the full Playwright browser matrix were
not exercised in this session. `playwright test --list` discovers 6 synthetic smoke cases;
listing is not execution. The existing half-hour availability automation was updated to
schema 2 and resumed; a future scheduled run has not been claimed as verified.

## Responsive layout verification — 2026-12-03

Reproduced horizontal overflow: a 390px viewport produced a 707px document. The tracker now
uses shrinkable grid tracks, bounded form controls and wrapping content. The application
history table reflows into cards below 761px without duplicated controls or lost table
semantics. Mobile navigation stays visible; inputs/selects use 16px text and 44px touch targets.
Obsolete legacy-board selectors were removed and shared Button palette variables defined.

Browser validation rendered the actual TrackerScreen with synthetic long company names and
resume filenames in a temporary, local-only harness. Widths 320, 375, 430, 768, 1024 and 1440
had document scroll width equal to client width. Open details and a status change were
verified at 375px. A production bundle of that harness passed 320px and 1440px checks.
This exercises layout and local UI behavior, not Google login or Firestore writes. The
harness was removed and is not part of the deployed site. Independent source review found
no actionable regression; physical iOS/Android devices and VoiceOver were not tested.

## Jobs-only board — 2026-12-20

The current working tree reads only optional job-discovery reports alongside schema
and owner metadata. Unrelated legacy timestamps and pending counts are ignored. Existing
records and authentication are retained. The interface separates openings, application
history and résumé references. Manual submissions can advance to interview or rejection
using the existing history override and undo mechanism.

Local validation used Node 24.16.0, npm 11.13.0 and Next 16.5.0. The test suite includes
41 tests across eight files, including synthetic route navigation, status changes and
undo. The production export contains no example route. No live data changes or deployment
were performed. The production browser suite was blocked before running scenarios because
the environment denied the preview server permission to listen on 127.0.0.1:4317 (EPERM).
The updated desktop and mobile layout still needs visual verification.
