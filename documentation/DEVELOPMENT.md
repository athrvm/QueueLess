# Development log

## 19 December 2026 — Phase 1 · Backend foundation

Completed the CommonJS Express app, HTTP server, validated environment, MongoDB lifecycle, security headers, single-origin credentialed CORS, request logging, JSON size limit, readiness route and shared error responses. The HTTP server can host Socket.IO later. CORS controls browser access and does not provide authorisation or CSRF protection.

- Node 22.22.1 and npm 9.2.0. No existing project files. Git did not recognise the workspace as a repository.
- Fixed origin validation to accept localhost and handle malformed URLs safely. Replaced Jest with Vitest after the suggested Jest downgrade retained 18 moderate dependency findings. Final npm audit reported zero vulnerabilities.
- Vitest and Supertest passed 13/13 checks covering configuration, allowed and untrusted origins, security headers, readiness, 404, malformed and oversized JSON, and sanitised 500 responses.
- Live test with a checksum-verified temporary MongoDB 8.0.16 on loopback port 27943 and HTTP port 51943. Confirmed startup, 200 health, 404 unknown route, 400 malformed JSON and 503 after database shutdown. SIGTERM closed the server cleanly. Offline startup and invalid PORT each exited with code 1.
- The temporary database was stopped. Local development requires MongoDB or a configured Atlas URI. No persistent service or Atlas deployment was configured.

## 19 December 2026 — Module 2.1 · Customer registration

Added POST /api/v1/auth/register, the User model, a strict Zod validator, controller, service and registration tests. The server assigns the customer role, leaves organisation null and waits for the unique email index before listening. Duplicate inserts return 409. Other write failures use the existing central handler.

- bcrypt uses cost 12. The validator preserves whitespace and rejects passwords under 12 code points, blank passwords and inputs over 72 UTF-8 bytes. The response uses an explicit field list.
- express-rate-limit allows ten attempts per IP per 15 minutes. Counters reset on restart. Review shared IPs and proxy settings before deployment. The explicit 409 reveals whether an address is registered.
- npm reported zero known vulnerabilities at installation. The database-free run passed 28 checks and skipped three integration cases. With temporary MongoDB 8.0.16 on loopback port 27943, all 31 passed, including all 13 foundation tests.
- Confirmed hidden hashes, exact password comparison, rejection of privileged fields, the byte boundary, sanitised write failures and 429 responses. Three simultaneous email variants yielded one 201, two 409s and one record.
- Updated the README and Word report. Registration creates no session. Administrator registration awaits approval for Module 2.2.

## 19 December 2026 — Module 2.2 · Organisation administrator registration

POST /api/v1/organisations creates an active organisation and a new admin in one transaction. Strict nested schemas reject client-supplied roles and ownership fields. Registration routes share credential validation and one per-process IP limit. No new dependencies.

- Added a unique normalised slug index. Startup waits for both model indexes. Removed a redundant User.init() call from the readiness ping.
- Hash passwords before opening the transaction. Save the user first and the organisation second using the same session. A slug conflict rolls back the user. Existing customers cannot be converted into administrators through this endpoint.
- The first standalone check returned 500 because the driver rewrote the transaction error. The service now checks MongoDB topology with hello before hashing. Retesting confirmed 503, zero partial records, customer 201 and health 200.
- MongoDB 8.0.16 single-node replica set on loopback port 27945. All 51 tests passed after the fix. Two simultaneous slug claims produced one 201, one 409 and a single linked pair. Without MongoDB, 44 tests passed and seven integration tests were skipped.
- Updated the README and technical report. The temporary servers were stopped. A persistent transaction-capable deployment is still required for ongoing use. No session is created. Module 2.3 (login) awaits approval.

## 19 December 2026 — Module 2.3 · Login

POST /api/v1/auth/login accepts JSON email and password only. Normalise the email, preserve password spaces and reject passwords beyond bcrypt’s 72-byte boundary. Use a cost-12 dummy comparison for unknown accounts. Unknown users, wrong passwords and inactive accounts share a generic 401 response.

- Added jsonwebtoken. The local ignored .env contains a generated 32-byte secret. Startup validates 64 hex characters. No signing key is included in the template. npm reported zero known vulnerabilities on installation.
- HS256 signs the user ID and timestamps. The one-hour host-only cookie uses HttpOnly, SameSite=Lax, Path=/api/v1 and production Secure. Only public account fields appear in JSON. Login requires JSON and checks supplied origins. The ten-failure limit per IP per 15 minutes is process-local and separate from registration.
- All 68 tests passed with a disposable MongoDB 8.0.16 replica set. The database-free run passed 58 and skipped ten. Verified customer and administrator login, production cookie flags, signature and expiry at the expiry timestamp, inactive and invalid credentials, blocked origins, validation and rate limiting. Verified local configuration without displaying the secret.
- Tests inspected HTTP responses via Supertest. Browser deployment remains untested. Lax cookies require same-site frontend and API hosting for browser API calls. The temporary database was stopped. Authentication middleware, logout and current-user retrieval remain pending.

README and Word report updated. Awaiting approval for Module 2.4.

## 19 December 2026 — Module 2.4 · Authentication middleware

Added requireAuth(config) as a route-level middleware chain using cookie-parser. Moved the login cookie name, lifetime, signing and verification into src/utils/session.js. Public endpoints remain unchanged. No production test endpoint was added.

- Accept the login cookie only. Check HS256, expiry, issue time, maximum age and ObjectId format before querying MongoDB. Ignore any role or organisation claims. Read the active account on every protected request and attach only public fields to req.user.
- Invalid sessions and missing or inactive accounts return the same 401. Database failures reach the central error handler. Protected responses use no-store. npm reported zero known vulnerabilities when installing cookie-parser.
- All 89 tests passed on a temporary MongoDB 8.0.16 replica set. The database-free suite passed 75 and skipped 14. The 21 new tests covered invalid cookies, expiry, unsupported algorithms, login cookie reuse, account changes, deactivation, missing accounts, sanitised errors and isolation of the test route.
- Updated the README and technical report. Protected-route behaviour was tested through Supertest. Role checks, tenant isolation and CSRF checks for future private writes remain separate responsibilities. Logout and the current-user endpoint are pending.

Awaiting approval for Module 2.5, logout.

## 19 December 2026 — Module 2.5 · Logout

Added POST /api/v1/auth/logout. Login and logout share the cookie scope and security flags. Only login sets a positive lifetime. Logout uses Express clearCookie and returns HTTP 200 even if the cookie is absent or stale. No dependencies were added.

- The controller accepts the configured origin or a JSON request without an Origin header. It rejects foreign and null origins and origin-free forms before sending any cookie expiry. Responses use no-store.
- The database-free suite passed 85 checks and skipped 15. All 100 tests passed on a disposable MongoDB 8.0.16 replica set. Ten logout tests cover cookie expiry, production settings, stale cookies, cross-site requests and HTTP methods. One integration test uses two Supertest clients and a protected test route.
- The signed-in client retained access after a blocked request and received 401 after successful logout. Repeating logout returned 200. The other client retained access. A previously copied token can still work until expiry because there is no server-side revocation list.
- Updated the README and Word report. Browser and Postman behaviour was not manually tested. Module 2.6, current-user retrieval, awaits approval.

## 19 December 2026 — Module 2.6 · Current user and Phase 2 review

GET /api/v1/auth/me runs requireAuth(config) and returns the current user's id, name, email, role and organisation in data.user. The controller reuses req.user. One active-user lookup supplies the response and the request does not issue a replacement cookie. No new dependencies.

- Replaced the test-only protected route with the real endpoint in tests/auth.middleware.test.js. Verified customer and administrator responses, including null versus a linked organisation ID. Supplying the other account's ID in a query did not switch identities. Exact field checks exclude tokens, password hashes and internal fields.
- A single Supertest client received 401 before login, 200 after login and 401 after logout. Repeated requests retained the session. The endpoint reflected database updates, rejected inactive and missing accounts and returned no-store. Invalid and expired cookies were rejected before looking up a user.
- The full suite passed 102/102 on a temporary MongoDB 8.0.16 replica set. Without MongoDB, 86 passed and 16 integration cases were skipped. The Phase 2 regression checks cover both registration flows, bcrypt storage, credential rejection, cookie issuance and expiry, protected access and logout.
- Updated the README and Word report. Browser and manual Postman testing remain unverified. Logout clears the current cookie without revoking previously copied tokens. Staff onboarding and organisation management remain outside Phase 2.

Phase 2 backend acceptance checks passed. Awaiting approval for Phase 3.

## 19 December 2026 — Phase 3 · Organisation management

### 3.1 Access control

Added role.middleware.js with a reusable role check and an owner filter derived from the current user. The private query must match organisation ID, owner ID and active status. Five focused checks passed. Customers and staff cannot use owner endpoints. A staff fixture exercises denial before invitations exist.

### 3.2 Private organisation

Added GET /api/v1/organisations/me to separate private fields from the public ID route. Four endpoint tests passed, including two independent owners, ignored query IDs, incorrect ownership and inactive records.

### 3.3 Updates

PATCH /api/v1/organisations/:id checks the target ID, JSON content type and browser origin. A single filtered update validates allowed fields and preserves omitted values. All nine read and update tests passed. Verified failed cross-tenant writes, no changes on slug collision and rejection of owner or status changes.

### 3.4 Public discovery

GET /api/v1/organisations and GET /api/v1/organisations/:id return active profiles with an explicit field list. Added an index for active records ordered by name and ID. Search treats punctuation literally. Substring search may scan many active records at scale.

### Verification

- All 120 Vitest checks passed with a temporary MongoDB 8.0.16 replica set. The default run passed 93 and skipped 27 integration cases.
- Newman executed all 29 requests and 68 assertions in the four Postman folders with zero failures against the local API. The desktop Postman UI was not exercised. The collection creates test records and changes the active login. Use a disposable database.
- Updated the README, manual Postman guide and Word report. No application dependencies added. Phase 4 staff management awaits approval.

## 19 December 2026 — Git and GitHub conventions

Documented the QueueLess review workflow in [CONTRIBUTING.md](CONTRIBUTING.md), the README and the technical report. Topic branches target the relevant integration branch. Phase pull requests target main. The guide separates first publication from routine development and covers commit types, staged-file checks, test evidence, merge commits and branch synchronisation.

This entry records documentation changes only. It does not assert that any branch, commit, push, pull request or merge took place. The developer handles those operations.

## 19 December 2026 — Pause checkpoint · Phase 4

Phases 1–3 are complete. Phase 4 is in progress. Module 4.1 has a StaffInvitation schema, startup index initialisation, a random token and SHA-256 digest helper, and two passing model/helper tests. The default invitation lifetime is 24 hours. Database enforcement of the pending-invitation index and the full regression suite have not yet been verified for Phase 4.

Resume by checking the temporary test environment and verifying Module 4.1 against MongoDB, then complete 4.2 invitation creation, 4.3 validation and expiry, 4.4 transactional staff creation, 4.5 staff and invitation lists and revocation, and 4.6 role and tenant isolation tests. The full phase is authorised. No Phase 4 API endpoints have been implemented yet.

Outstanding deliverables include the six-folder Postman collection, manual URLs and JSON examples, test results, README, development log and Word report updates. The developer handles all Git and GitHub operations. Provide guidance only.

## 19 December 2026 — Phase 4 staff management complete

This entry supersedes the pause checkpoint above.

- **4.1** Verified the pending invitation index against MongoDB. Each 32-byte token expires after 24 hours. Only its SHA-256 digest is stored.
- **4.2** Added owner-only invitation creation with email normalisation and duplicate checks. The owner must verify the recipient and pass the one-time secret privately. Email delivery and mailbox verification are outside this implementation.
- **4.3** Added non-consuming preview and expiry checks. Expired records remain in history and can be replaced. Creation, preview and acceptance share an IP rate limit.
- **4.4** Added transactional acceptance and staff registration. The invitation determines the email and organisation. The server assigns the staff role. Sign-in remains separate.
- **4.5** Added paginated staff and invitation lists, pending invitation revocation and reissue through a fresh invitation.
- **4.6** Enforced active staff membership during login and session checks. Verified owner isolation, role restrictions, duplicate issues, competing claims, revocation and rollback.

### Verification

All 147 Vitest checks passed on a disposable MongoDB 8.0.16 replica set. The database-free run passed 103 and skipped 44. No application dependency was added.

Newman initially reported a script variable collision with Postman’s built-in data variable. After renaming the local binding, a fresh run of the [six-folder collection](../postman/QueueLess-Phase-4.postman_collection.json) passed 49 requests and 111 assertions. The Phase 3 regression passed 29 requests and 68 assertions. The Postman desktop interface was not exercised. See the [manual examples](../postman/Phase-4.md) for test setup and cleanup of active invitations.

Updated the README and Word report. Phase 5 queue management awaits approval. The developer handles all Git and GitHub operations.

## 19 December 2026 — Running the full test suite

Added the Docker replica set instructions to the README under Verify and to Chapter 17 of the technical report. The instructions cover initialisation, primary readiness, both test port variables, the expected Phase 4 totals and how to reuse the container. This documentation update did not change or rerun the tests.

## Phase 5 — Queue management complete

Added the Queue model, create and list endpoints, queue details, partial updates, and pause and resume. New queues start active with a token counter of 1. Prefixes are case-normalised and unique within each organisation. Inactive records cannot be paused or resumed.

All five routes require an active organisation owner. Queue queries and writes match the organisation from the session. Staff assignments, public discovery and customer ticket issuance are scheduled for later phases.

All 155 backend tests passed against MongoDB 8.0.16 with a local replica set. The run without MongoDB passed 106 tests and skipped 49. Coverage includes concurrent duplicate creation, failed update consistency, status transitions, inactive organisations and cross-organisation requests.

The [Phase 5 Postman guide](../postman/Phase-5.md) covers all eight submodules. The first Newman run exposed a malformed dynamic variable in the fixture setup. After correction, the collection passed 33 requests and 81 assertions on a fresh test database. The Postman desktop interface was not used.

Updated the README and Word report. Phase 6 customer queue operations are next.

## Phase 6 — Customer queue operations complete

- **6.1** Added the QueueEntry model, ticket and active-entry unique indexes, and history and waiting-position indexes.
- **6.2** Added public discovery and customer-only joining. Discovery lists active queues in active organisations. Paused queues return 409 when a customer attempts to join.
- **6.3–6.4** The counter increment and entry insert commit in one transaction. Failed duplicates roll back the increment. One customer can have one waiting or called entry per queue. The ticket label preserves the issued prefix.
- **6.5–6.6** Added customer-only details and one-based position among waiting entries. Non-waiting entries have a null position. Details show the currently served ticket if a called entry exists.
- **6.7–6.8** Added conditional waiting-entry cancellation and paginated customer history. Foreign entries return 404. A cancelled entry remains in history and the customer can rejoin for a new ticket.
- **6.9** Verified parallel joins by distinct customers and duplicate joins by one customer. Verified that concurrent cancellation succeeds once, and that a cancellation moves customers behind it forward.

All 162 backend tests passed on a disposable MongoDB 8.0.16 replica set. The suite without MongoDB passed 107 and skipped 55. Newman passed 40 requests and 53 assertions across all nine collection folders. The Postman desktop interface was not used. See the [Phase 6 Postman guide](../postman/Phase-6.md) for manual examples and the import file.

The README and Word report were updated. Staff service actions and audit events remain in Phase 7. Live updates remain in Phase 8.

## Phase 7 — Staff queue operations complete

- **7.1** Added owner-managed queue assignments, a list of assigned queues and paginated waiting and historical entry views.
- **7.2–7.5** Added FIFO calling, completion and skipping. Only assigned staff can act. A partial unique index allows one called ticket per queue. Pausing stops new calls and allows the current service to finish. A skipped customer can rejoin with a new ticket.
- **7.6–7.7** Added queue status counts and staff audit events with entry, queue, organisation, actor and timestamp. Assigned staff and the owner can read statistics and audit history. Ticket mutations and events commit together.
- **7.8** Verified concurrent calls, competing completion and skip requests, rollback when audit persistence fails, and access boundaries. Existing queues start with no staff assignments.

All 172 backend tests passed against a disposable MongoDB 8.0.16 replica set. The suite without MongoDB passed 108 tests and skipped 64. Newman passed 48 requests and 65 assertions for Phase 7. The Phase 6 regression passed 40 requests and 53 assertions. These runs used Newman with the local API.

Updated the README, [Phase 7 Postman guide](../postman/Phase-7.md), collection and Word report. Socket.IO integration is the next phase.

## Phase 8 — Socket.IO integration complete

- **8.1–8.2** Attached Socket.IO to the shared HTTP server under the existing login cookie path. Connections verify the session, active account and browser origin. Socket connections close on session expiry or when their cookie is used to log out.
- **8.3–8.4** Added queue and organisation subscriptions with role, organisation, assignment and ticket checks. Fan-out rechecks access before sending an update and sends one copy to eligible sockets subscribed through both rooms.
- **8.5–8.6** Added queue broadcasts after successful database writes and private ticket position updates for the affected customers. Shared room payloads omit customer identifiers and ticket details.
- **8.7** Added a terminal listener that resubscribes on reconnect and reads a REST snapshot. Live delivery uses the single-process adapter and does not replay offline messages.
- **8.8** Verified real Socket.IO clients over WebSocket and polling, private positions, room isolation, assignment changes, reconnection and logout.

The local MongoDB replica set run passed all 179 backend tests. With no MongoDB test ports, 110 tests passed and 69 were skipped. Newman passed 28 requests and 31 assertions in the Phase 8 HTTP trigger collection, and 48 requests and 65 assertions in the Phase 7 regression. A live-server smoke test verified the terminal listener’s subscription, REST snapshot, queue pause broadcast and private position. The Postman desktop interface was not exercised.

Updated the README, [live-event guide](../postman/Phase-8.md), Postman collection and Word technical report. Phase 9 covers the application frontend.

## 20 December 2026 — Phase 1–3 Postman assets

Added importable Postman collections for Phases 1 and 2 and standalone guides for Phases 1–3. Moved the existing Phase 3 walkthrough to its own file and indexed all eight phases in postman/README.md.

Newman passed 5 requests and 14 assertions for Phase 1, 16 requests and 38 assertions for Phase 2, and 29 requests and 68 assertions for Phase 3 against the current API on a disposable MongoDB replica set. The separate Phase 1 outage check returned HTTP 503 after stopping that test database.

## Code0 review follow-up

Recorded two distinct Code0 activities in the README covering the authentication trace and the Socket.IO guide review. Updated the live-event guide to identify the rejoined ticket for cancellation and clarify acknowledgements, subscription failures and reconnection. A separate Vitest run passed all 55 checks across login, authentication middleware, logout and live Socket.IO on a disposable MongoDB replica set.

Added the third Code0 activity to README.md and CODE0.md. The review traced the staff call transaction, partial unique index and audit write. A separate replica-set run passed all 10 staff queue operations tests, including simultaneous calls and rollback after an audit write failure.

## Phase 9 — React frontend · 20 December 2026

### 9.1–9.3 · Setup and authentication

Added the Vite application under `frontend/`. React Router separates the public board and account screens from role-specific workspaces. Axios includes the session cookie. Client schemas mirror the server’s sign-in, registration, invitation, organisation and queue rules. Express still enforces access and validates writes.

### 9.4–9.8 · Customer workflow

Customers can search for organisations, open a profile, choose a queue and track a ticket. The ticket shows the current call, position and waiting count ahead. Leaving requires confirmation. The history lists previous and current tickets.

### 9.9–9.11 · Admin and staff workflows

Admins can edit organisation details, create and update queues, pause and resume service, review counts, invite staff, revoke invitations and assign staff. Assigned staff can see the waiting list and call, complete or skip tickets.

### 9.12–9.14 · Live updates, display and responsive behaviour

Authenticated queue screens resubscribe and refresh on connection. The independent public board polls a restricted display endpoint every five seconds. The existing queue operations test now asserts the entire public response during a pause and the order of recent calls after service. No protected staff route was opened to the public.

The production build, four client validation tests and 179 backend tests passed. A Chromium workflow used five isolated sessions and checked mobile, tablet and desktop widths. It verified registration, settings, invitations, assignment, pause and resume, joining, live position changes, public display, completion, skipping, cancellation, history and logout. A startup issue and a registration timing problem in the test were corrected. See [setup, screenshots and verification](README.md#phase-9-react-frontend). Further browser and physical-device coverage belongs to Phase 10.

## Phase 10 — Testing and quality assurance · 21 December 2026

Verified the demo seed reset safeguards and the two browser recovery cases alongside the existing regression suite. All 180 backend tests across 15 files, four frontend validation tests and nine Playwright executions passed. Chromium, Firefox and WebKit each completed the five-session workflow, keyboard retry and expired-session checks. The Vite production build passed with ignored client directive warnings.

Restored dependencies from both lockfiles and ran against disposable MongoDB replica sets. WebKit needed six local libraries and a temporary launcher that retained their search path. No application source or system package changes were required. See the [QA report](Phase-10-QA.md) for reproduction steps and remaining device and deployment checks. Phase 11 deployment has not started.

## Phase 12 — Project documentation · 21 December 2026

QueueLess runs locally. The screenshot walkthrough follows one ticket from the waiting list to the counter. The project README now links to focused setup, architecture, data model, API, verification and demonstration guides. Both reports are available as PDFs. Editable Word files stay local.

Both lockfiles installed in a clean local copy with the npm cache. All four client validation tests passed and Vite built the production assets. The build reported ignored client directives and a removed dependency annotation. A fresh local MongoDB replica set supplied fictional records for the screenshots. The walkthrough confirmed that finishing GP003 and calling the next ticket updated GP004 on the customer screen and the public board. The full regression totals remain those recorded in Phase 10.
