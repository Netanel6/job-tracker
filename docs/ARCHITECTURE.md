# Tracker architecture

## Ownership

| Location                                                  | Responsibility                                                            |
| --------------------------------------------------------- | ------------------------------------------------------------------------- |
| `src/app/page.tsx`                                        | Static server route; includes no private data                             |
| `src/app/TrackerRoute.tsx`                                | Client lifecycle, service creation, fragment navigation, focus and reload |
| `src/app/composition/tracker-client.ts`                   | Validated public Hosting config, Firebase SDK construction                |
| `src/feature/tracker/domain`                              | Immutable models, repository contracts, status merge semantics            |
| `src/feature/tracker/data`                                | Firebase auth/Firestore adapters, unknown-document decoding, transactions |
| `src/feature/tracker/presentation`                        | Pure reducer, screen-local controller, typed React content                |
| `src/core/result`, `src/core/designsystem`                | Reused Starter result and button primitives                               |
| `scripts/firebase-admin.mjs`, `scripts/migrate-board.mjs` | Administrative migration; never client dependencies                       |

The retained catalog feature is an unused Starter reference, not an application route.
Its HTTP/core configuration helpers remain isolated and are not the tracker's data source.

## Execution

```mermaid
flowchart LR
  Route[Client route] --> Factory[Composition root]
  Factory --> Auth[Session repository]
  Factory --> Repository[Board repository]
  Controller[Screen controller] --> Auth
  Controller --> Repository
  Repository --> Firestore[Firestore collections]
  Repository --> Decoder[Runtime decoders]
  Controller --> Reducer[Pure screen reducer]
  Reducer --> Screen[React screen]
  Screen --> Controller
  Controller --> Route
```

The domain has no React, Firebase, environment or transport imports. Presentation imports
only domain contracts and shared primitives; the route injects concrete collaborators.
Firestore documents never contain rendered markup. React escapes text; data decoders accept
only HTTPS source links. No `innerHTML`, script-loaded board engine, or stored JSON payload
is used by the application.

## Lifecycle and concurrency

The route fetches public Hosting configuration with a 15-second timeout and aborts on
unmount. Firebase's app handle is reused; private board values are not module singletons.
Authentication changes clear board state, unsubscribe prior listeners, invalidate operation
generations and abort outstanding UI operations. Strict Mode cleanup is exercised in tests.

The repository listens to metadata and four collections. It emits only after all initial
snapshots arrive, reports an initial 15-second timeout, and marks cached/pending data as
not connected. Terminal listener failure closes the subscription group and cannot be
replaced by stale success from another listener. Disposing closes all listeners and timers.

The controller serializes writes. Firestore transactions compare the expected previous
status before setting/deleting; three transaction attempts are allowed. Undo reverses the
same compare-and-set operation and refuses to overwrite a newer value. A 15-second UI
write timeout aborts local ownership. Firebase cannot cancel an already committed write;
the message therefore asks the user to inspect synchronized state rather than claiming
that a timeout guarantees failure. Late results after sign-out/unmount are ignored.

Renderable state contains loading/data/error/busy and the last reversible data change.
It contains no navigation or notification effect queue. Successful updates use
the active route callback. The route owns reload and hash navigation. No exactly-once
side-effect guarantee is made.

## UI and security

Availability and application progress are independent. Explicit unknown resume uses an
empty string; missing resume on an old history override inherits the original record.
An explicit unsubmitted reset hides submission details. Native links, hash anchors,
selects and details preserve keyboard and direct-link behavior. Closed vacancies retain
readable source links. The route observes hash changes and focuses the selected section
or record once board data is available. Only one section renders at a time. Section
switches retain filters. A direct record link remounts the content with clean filters,
showing all openings for a linked job. Authentication changes clear local filters.

All private collection reads and status writes require the verified owner's identity in
Firestore rules. Structured source documents can only be changed administratively. Firebase
web config is public by design; CLI OAuth credentials remain outside the browser bundle.
