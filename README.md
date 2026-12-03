# Job Tracker

Private Hebrew career board built on WebStarter's feature boundaries, injected repositories,
pure reducers, shared result types, design primitives and import-boundary checks.

## Run

Use Node 24.16.0 and npm 11.13.0. `npm ci`, then `npm run dev` for development.
Firebase configuration comes from the Hosting-reserved `/__/firebase/init.json` endpoint;
plain localhost does not provide it. Use Firebase Hosting for authenticated integration.
`npm run build` produces a static site in `out`. No private board data is included in builds.
Deploy with `firebase deploy --only hosting,firestore:rules --project netanel-job-tracker`.

## Validate

- `npm run check`: typecheck, lint/boundaries, formatting, unit/component tests, build.
- `npm run docs:check`: documentation links and fences.
- `npm run test:e2e`: production static-server browser smoke checks with synthetic config.
  Requires installed Playwright browsers; no real authentication or API calls are used.
- Authenticated integration is verified separately on Firebase Hosting; never claim the
  synthetic checks demonstrate a completed Google sign-in.

## Documentation

- [Project facts and verification](docs/PROJECT_CONTEXT.md)
- [Architecture and ownership](docs/ARCHITECTURE.md)
- [Firestore contract](docs/WEB_CONTRACT.md)
- [Decisions and tradeoffs](docs/DECISIONS.md)
- [Acceptance gates and migration](docs/IMPLEMENTATION_PLAN.md)
- [Starter adoption context](docs/ADOPTION.md)
