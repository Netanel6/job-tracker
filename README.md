# Job Tracker

Job Tracker is a private, Hebrew-language web app for managing a job search. It brings
vacancies, application history, and résumé references into one board that works on desktop
and mobile.

## Why I built it

I was tracking job links, application statuses, and résumé versions in different places. I wanted
one place to decide which roles to pursue, see where I had already applied, and remember
which résumé I sent. I built the board in Hebrew with separate tracks for technology and
general roles so I could manage both searches together.

## Board navigation

The board opens on ready-to-apply jobs, newest first. Use the top navigation for
[openings](https://netanel-job-tracker.web.app/#openings),
[application history](https://netanel-job-tracker.web.app/#applications) or
[résumés](https://netanel-job-tracker.web.app/#resumes). Open a row's details to update
its status, review fit and gaps or choose a résumé. Sign-in is required.

## Previous design

These archived screenshots show the earlier single-page layout with sample records.

### Desktop

![Desktop job board with Hebrew right-to-left navigation, vacancy filters, and salary estimates](docs/screenshots/job-board-desktop.png)

### Mobile

<img src="docs/screenshots/job-board-mobile.png" alt="Mobile job board with filters and responsive vacancy cards" width="390">

### Application history

![Application history with status totals, filters, and recent applications](docs/screenshots/application-history.png)

## What it does

- **Review openings.** Search by company, role, or location. Filter by career track and
  switch between ready-to-apply, submitted, closed, and all vacancies.
- **Prepare an application.** Open the source listing, review the fit and gaps, and find the
  suggested résumé. Supported roles show a sourced estimate for gross monthly salary in
  ILS. Use the original listing to apply.
- **Track outcomes.** Record submissions, acknowledgments, interviews, and rejections.
  Store which résumé was sent, mark a vacancy as closed independently of its application
  status, and undo the latest status change.
- **Check job discovery.** The openings view shows the last reported job scan and the
  number of verified additions when available. New vacancies appear through Firestore.

## How it works

The project builds on WebStarter and uses Next.js, React, TypeScript, Firebase
Authentication, and Cloud Firestore. Next.js exports static files for Firebase Hosting.
After Google sign-in, the browser loads the board from Firestore and subscribes to updates.
Firestore rules restrict reads and status changes to the verified board owner.

| Area                                                     | Responsibility                                                                                                  |
| -------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------- |
| [App and composition](src/app)                           | Serves the static entry point and connects the client route to Firebase.                                        |
| [Tracker domain](src/feature/tracker/domain)             | Defines typed board records and repository contracts. Resolves application history and current status.          |
| [Tracker data](src/feature/tracker/data)                 | Validates Firestore documents, subscribes to updates, and uses transactions to protect concurrent status edits. |
| [Tracker presentation](src/feature/tracker/presentation) | Handles screen state, filtering, and rendering the responsive Hebrew interface.                                 |

The static build contains the application shell. Vacancy and application records are fetched
after sign-in. The [architecture guide](docs/ARCHITECTURE.md) explains the data flow,
subscription lifecycle, and status update rules in detail.

## Run locally

Use Node.js **24.16.0** and npm **11.13.0**.

```bash
npm ci
npm run dev
```

Open [localhost:3000](http://localhost:3000). The authenticated experience requires
Firebase Hosting, which provides the public Firebase configuration at
`/__/firebase/init.json`. A plain local server can run the shell and show the configuration
error state.

```bash
npm run build
npm start
```

The build writes static files to `out/`, and `npm start` serves that build locally.
The [Hosting workflow](.github/workflows/deploy-hosting.yml) packages and deploys the
static build to Firebase Hosting when run manually from `main`.

## Verification

| Command              | Coverage                                                                                                                        |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `npm run check`      | Type checking, lint and import boundaries, formatting, unit and component tests, and the production build.                      |
| `npm run docs:check` | Relative documentation links and Markdown fences.                                                                               |
| `npm run test:e2e`   | Browser smoke tests against the static build. Requires installed Playwright browsers and uses synthetic Firebase configuration. |

The browser smoke tests cover the signed-out shell and configuration errors. End-to-end
checks for Google sign-in and owner-only Firestore access require a configured Firebase
Hosting environment.

## Project documentation

- [Project context and verification history](docs/PROJECT_CONTEXT.md)
- [Firestore schema and scanner contract](docs/WEB_CONTRACT.md)
- [Architecture decisions](docs/DECISIONS.md)
- [Implementation and release checks](docs/IMPLEMENTATION_PLAN.md)
- [WebStarter adoption](docs/ADOPTION.md)
