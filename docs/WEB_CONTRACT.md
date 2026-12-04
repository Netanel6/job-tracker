# Firestore contract — schema 2

Project: `netanel-job-tracker`. Root: `boards/career`.

| Path                                            | Fields                                                                                                                                                                     |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| root metadata                                   | `schemaVersion: 2`, `ownerEmail: string`, `scannedAt: ISO timestamp string`                                                                                                |
| `openings/{id}`                                 | `company`, `role`, `track`, `location`, `cv`, `fit`, `gap`, `url`, `source`; optional `portfolio`, `checkDuplicate`, `addedAt` (ISO timestamp), original provenance fields |
| `applications/{id}`                             | `company`, `role`, `track`, `status`, `origin`, nullable `date`/`resume`; optional `summary`, `salary`, `baseline`, `links: [{label,url}]`                                 |
| `resumes/{id}`                                  | `file`, `libraryId`                                                                                                                                                        |
| `statuses/{openingId}`                          | `state: submitted or confirmed`, optional `resume`                                                                                                                         |
| `statuses/history:{applicationId}`              | `state: unsubmitted, applied, receipt, interview, rejected or decision`, optional `resume`                                                                                 |
| `statuses/availability:{openingId}`             | `state: open or closed`                                                                                                                                                    |
| `statuses/availability:history:{applicationId}` | `state: open or closed`                                                                                                                                                    |

Root metadata may also hold `mailScanAt` and `jobsScanAt` (ISO timestamp strings),
`jobsAdded` and `mailSyncPending` (non-negative integer counts). Each scanner may report
its own completed check even when it finds nothing or a full synchronization is pending.
Job counts refer to verified additions in that scan. Mail pending counts refer to
outstanding board updates, not messages awaiting a reply from the owner. Report each
timestamp and its count together; retain the existing `scannedAt` semantics: the newest
fully synchronized mail scan. Metadata writes must be scoped to the relevant field names
and retain the existing update-time precondition. A missing or invalid optional value
does not block board rendering. No client write access is added.

New openings should include their first-added time as `addedAt` (ISO string). Keep it on later updates; for legacy records without a date the UI sorts them after dated openings.

Each vacancy/application/resume is a Firestore object document, not an encoded JSON string.
IDs remain stable through migration. A missing opening status means not submitted; a missing
availability document means open. Closed means the single UI option “נסגרה/בוטלה”. Historical
application status falls back to the original record. The existing JLife opening-to-history
mapping is retained. Resume overrides absent from old documents inherit baseline resume;
empty string explicitly means unknown. Availability does not alter progress or resume.

Document decoding rejects wrong types, enum coercion, unsupported metadata schema and unsafe
URLs. Missing optional legacy fields are mapped explicitly. Legacy blank tracks become
`unknown` during migration. Source URLs allow HTTPS only. Links use objects because Firestore
does not support directly nested arrays. Original extra provenance is preserved in storage.

## Client writes

Owner-only rules enforce key length, allowed fields, state sets by key namespace and resume
length. Source collections and root metadata are client read-only. Writes and undo compare
expected prior data inside a Firestore transaction. Client code never holds administrator
credentials. Build and automated test fixtures must not call real upstream APIs.

## Scheduled availability checks

Read `openings` and `applications` using their current document IDs; do not read a legacy
payload. Inspect exact job sources and require explicit closure/cancellation evidence.
HTTP failures, CAPTCHA, missing search results and a bare 404 are inconclusive. Do not reopen
closed jobs automatically. Update only the availability document, preserving application
progress and resume. Read its current document first and use REST `currentDocument.updateTime`
or `currentDocument.exists=false`; on conflict, reread rather than overwrite. Report the
source URL and observed evidence. Reuse existing Firebase CLI authorization without printing
tokens, creating accounts or weakening access rules.
