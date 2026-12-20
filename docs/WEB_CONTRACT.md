# Firestore contract — schema 2

Project: `netanel-job-tracker`. Root: `boards/career`.

| Path                                            | Fields                                                                                                                                                                     |
| ----------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| root metadata                                   | `schemaVersion: 2`, `ownerEmail: string`                                                                                                                                   |
| `openings/{id}`                                 | `company`, `role`, `track`, `location`, `cv`, `fit`, `gap`, `url`, `source`; optional `portfolio`, `checkDuplicate`, `addedAt` (ISO timestamp), original provenance fields |
| `applications/{id}`                             | `company`, `role`, `track`, `status`, nullable `date`/`resume`; optional `origin`, `summary`, `salary`, `baseline`, `links: [{label,url}]`                                 |
| `resumes/{id}`                                  | `file`, `libraryId`                                                                                                                                                        |
| `statuses/{openingId}`                          | `state: submitted or confirmed`, optional `resume`                                                                                                                         |
| `statuses/history:{applicationId}`              | `state: unsubmitted, applied, receipt, interview, rejected or decision`, optional `resume`                                                                                 |
| `statuses/availability:{openingId}`             | `state: open or closed`                                                                                                                                                    |
| `statuses/availability:history:{applicationId}` | `state: open or closed`                                                                                                                                                    |

Job discovery may report `jobsScanAt` (ISO timestamp string) and `jobsAdded`
(non-negative integer). Write the pair together after verifying additions, including
zero for a completed scan with no additions. Scope metadata writes to these fields and
retain the existing update-time precondition. Neither field is required for loading.
Only display a count with a valid job scan timestamp. Ignore unrelated legacy metadata.
The client cannot write scan reports.

New openings should include their first-added time as `addedAt` (ISO string). Keep it on later updates; for legacy records without a date the UI sorts them after dated openings.

Each vacancy/application/resume is a Firestore object document, not an encoded JSON string.
IDs remain stable through migration. A missing opening status means not submitted; a missing
availability document means open. Closed means the single UI option “נסגרה/בוטלה”. Historical
application status falls back to the original record. Match a historical application by ID first, then by an unambiguous
company, role and listing URL. A manual submission can advance to interview or rejection
with a `history:{openingId}` override, even without a source application document. Resume overrides absent from old documents inherit baseline resume;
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

### Job scan reports

The scanner creates immutable documents at `boards/career/jobScanReports/{runId}`
with `jobsScanAt` (UTC ISO timestamp), `jobsAdded` (read-back verified opening count),
`feedsChecked` (successfully read direct feeds), `feedsTotal` (configured direct feeds),
`errors` (feed, opening verification or run failures), and `uncovered` (sources without
automatic coverage). Counts are nonnegative integers; checked cannot exceed total.
Zero-result scans also create reports. Only the owner can read them from the client;
clients never write reports. The board uses the newest valid report when newer than
legacy metadata, and does not block board access if the optional report read fails.
