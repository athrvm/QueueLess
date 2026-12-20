# QueueLess

The backend supports database readiness checks, customer and organisation registration, login, current-user retrieval and logout. Owners can manage their organisation profile. Active organisations are publicly searchable. Owners can invite staff, review their directory and revoke pending invitations. Owners can also create, edit, pause and resume their queues. Customers can discover active queues, join, track their ticket, cancel a waiting entry and view their history. Assigned staff can now call, complete and skip tickets. Socket.IO delivers live queue notifications and private ticket updates.

## Run locally

Start the API below, then [launch the React frontend](#phase-9-react-frontend).

Use Node.js 22.13 or later in the Node 22 series, npm and a reachable MongoDB instance.
From the project root, run

```sh
cd backend
npm ci
test -f .env || cp .env.example .env
```

Edit `.env` if needed. The defaults use MongoDB at `127.0.0.1:27017/queueless`, HTTP port 5000 and the browser origin `http://localhost:5173`. Use an exact origin without a path or trailing slash. For Atlas, set `MONGODB_URI` privately. Never commit credentials. Exported variables take precedence over the file.

For a fresh setup, generate a signing secret locally and paste the result into the empty `JWT_SECRET=` line in `.env`. Keep an existing valid secret. Changing it invalidates previously signed tokens. Use a separate production secret stored in the hosting environment.

```sh
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Startup requires exactly 64 hexadecimal characters for JWT_SECRET. Run `npm start` or `npm run dev` for automatic restarts. Wait for the listening message. A failed initial MongoDB connection prevents startup. Ctrl+C closes HTTP before disconnecting Mongoose.

## Postman testing

See the [Postman index](../postman/README.md) for all eight phase guides and importable collections. Start with [Phase 1 readiness and HTTP checks](../postman/Phase-1.md) or [Phase 2 authentication](../postman/Phase-2.md).

## Code0 development experience

I used [Code0 in VS Code](https://marketplace.visualstudio.com/items?itemName=frigga.code0) with the Codex provider to review the backend before frontend integration. The findings below were checked separately against the repository and its tests. See the [Code0 activity record](CODE0.md) for the tasks, outcomes and test command.

### 1. Trace authentication for React integration

- **Task and assistance** — Code0 traced login, current-user retrieval and logout through the routes, middleware and session utilities. It identified the HttpOnly session cookie and the need for credentialed requests.
- **Separate verification** — Checked the route and [session utility](../backend/src/utils/session.js). The [login](../backend/tests/login.test.js), [middleware](../backend/tests/auth.middleware.test.js) and [logout](../backend/tests/logout.test.js) suites cover cookie issuance, authenticated requests and rejection after logout.
- **Outcome** — The React integration checklist calls for `credentials: 'include'`, session restoration through `GET /auth/me`, and clearing client user state after a successful logout.

### 2. Review the Socket.IO walkthrough

- **Task and assistance** — Code0 compared the guide with the socket handlers and terminal listener. It confirmed the handshake path, event names and argument shapes. It spotted an undefined cancellation variable and unclear acknowledgement and reconnection steps.
- **Separate verification** — Compared the [handlers](../backend/src/sockets/realtime.js) and [terminal listener](../backend/scripts/watch-live.js) with the guide. The [live integration tests](../backend/tests/realtime.test.js) cover subscription replies, private position updates and reconnecting with real Socket.IO clients.
- **Outcome** — The [updated walkthrough](../postman/Phase-8.md) names the rejoined ticket used for cancellation and explains how Postman subscription replies and terminal acknowledgements differ. It also distinguishes reconnecting in Postman from automatic reconnects in the terminal listener.

### 3. Trace concurrent staff calls

- **Task and assistance** — Code0 identified the transaction, the partial unique index that limits each queue to one called ticket, and the audit write inside the same transaction.
- **Separate verification** — The [concurrent-call test](../backend/tests/queue-operations.test.js#L126) checks for one HTTP 200, one HTTP 409 and one audit event while the second ticket remains waiting. It also checks that MongoDB rejects an attempt to mark the second ticket called.
- **Outcome** — The staff UI can refresh the current ticket after a competing call returns 409.

Separate verification against a disposable MongoDB replica set passed 55 authentication and Socket.IO tests and all 10 staff queue operations tests.

## Register a customer

With the server running, send this JSON from Postman or use a terminal.

```sh
curl -i http://localhost:5000/api/v1/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"name":"Sam Rai","email":"sam@example.org","password":"Sample only 2026!"}'
```

Use a disposable test address and password. The API accepts only these three fields. Names are trimmed and limited to 100 characters. Emails are trimmed, lowercased and limited to 254 characters. Passwords must contain at least 12 Unicode code points, include a non-whitespace character and fit within 72 UTF-8 bytes. Spaces are preserved.

HTTP 201 returns `data.user` with `id`, `name`, `email` and `role` (customer). There is no login cookie. Repeating the email returns 409. Invalid fields, including a supplied role, return 400. The eleventh attempt from one IP in 15 minutes returns 429. This limit is local to the running process.

## Register an organisation and its administrator

Use a transaction-capable MongoDB replica set or sharded cluster. A standalone server still supports customer registration and health checks, but organisation registration returns 503. A successful health check alone does not confirm transaction support.

For a fresh local test instance with MongoDB installed, start a separate loopback server in one terminal and leave it running.

```sh
mongod --replSet rs0 --bind_ip 127.0.0.1 --port 27018 --dbpath "$(mktemp -d)"
```

In a second terminal, initialise this new instance once. Wait for the primary election before starting the backend from `backend/`.

```sh
mongosh --port 27018 --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27018"}]})'
mongosh --port 27018 --eval 'db.hello().isWritablePrimary'  # wait for true
MONGODB_URI='mongodb://127.0.0.1:27018/queueless?replicaSet=rs0' npm start
```

This temporary setup is for local testing only. For ongoing development use a persistent replica set or a transaction-capable Atlas deployment and set MONGODB_URI privately.

```sh
curl -i http://localhost:5000/api/v1/organisations \
  -H 'Content-Type: application/json' \
  -d '{
    "admin":{"name":"Jo Rai","email":"jo@example.org","password":"Example only 123!"},
    "organisation":{"name":"ABC Clinic","slug":"abc-clinic","address":"Pune"}
  }'
```

The administrator uses the customer credential rules and must have an unused email. Organisation name (1–100 characters) and slug (1–80) are required. Slugs are trimmed and lowercased, with ASCII letters, digits and single hyphens between words. Address (300 characters) and description (1,000) are optional. The server assigns the role and owner.

HTTP 201 returns `data.user` and `data.organisation`. The user's organisation ID matches the new organisation and its owner is the new user. No session is issued. Invalid or additional fields return 400. A duplicate email or slug returns 409 and neither new record persists. Both registration routes share the ten-attempt limit per IP per 15 minutes (429).

## Log in

Register the sample customer above first. In Postman, send a JSON POST to `http://localhost:5000/api/v1/auth/login` or run this example with disposable credentials. Keep the returned cookie private.

```sh
curl -i http://localhost:5000/api/v1/auth/login \
  -H 'Content-Type: application/json' \
  -d '{"email":"sam@example.org","password":"Sample only 2026!"}'
```

Expect HTTP 200 and `data.user` containing id, name, email, role and organisation (null for customers). The signed JWT is issued only in the host-only `queueless_session` cookie. Check the Cookies panel in Postman. It lasts one hour and uses HttpOnly, SameSite=Lax, Path=/api/v1 and Secure in production.

Only email and password are accepted. A malformed body returns 400, invalid credentials or an inactive user 401, a disallowed Origin 403, and non-JSON input 415. After ten failed login attempts per IP in 15 minutes the process returns 429. This counter is independent of registration.

Browser requests must use CLIENT_ORIGIN and include credentials. Use the same hostname locally for both ports. In production use HTTPS and same-site hosts such as app.example.org and api.example.org. Separate default Vercel and Render domains are cross-site, so browser requests between them will not carry a Lax cookie.

## Check the current user

After login, send `GET http://localhost:5000/api/v1/auth/me` in Postman using the same cookie jar and hostname. No request body, user ID or bearer header is required. A valid session returns HTTP 200. An example customer response follows.

```json
{
  "success": true,
  "message": "Current user retrieved",
  "data": {
    "user": {
      "id": "6789abcdef0123456789abcd",
      "name": "Sam Rai",
      "email": "sam@example.org",
      "role": "customer",
      "organisation": null
    }
  }
}
```

Administrators receive their organisation ID. Only the session identifies the account. Query parameters cannot select another user. A client can repeat the request after a page refresh to restore its signed-in view. The request does not extend the one-hour session or return the token or password hash.

With an empty cookie jar, after logout or with an expired session, expect HTTP 401 and `{"success":false,"message":"Authentication required"}`. A server error is distinct from a signed-out session.

## Log out

After login, use the same Postman cookie jar and send `POST http://localhost:5000/api/v1/auth/logout` with **Body → raw → JSON** set to `{}`. Expect HTTP 200 and `{"success":true,"message":"Logout successful"}`. Check that Postman has removed `queueless_session` for this host. Repeating the request is safe even with a missing, invalid or expired cookie.

Browser clients must include credentials and send the configured CLIENT_ORIGIN. No body is needed with that origin. A supplied foreign or null origin returns 403 without clearing the cookie. Clients without an Origin header must send a JSON body. This prevents a cross-site form from triggering logout.

Logout expires the matching cookie on the current client. It does not revoke a copied JWT or log other devices out. A copied token may still authenticate an active account until its one-hour expiry. Repeat `GET /api/v1/auth/me` with the same client to confirm HTTP 401.

## Protect a route

Import `requireAuth` from `src/middleware/auth.middleware.js` and use it before a private handler, for example `router.get(path, requireAuth(config), handler)`. Supply the validated server configuration. Cookie parsing runs only on routes that opt in. Registration, login and health remain public.

The middleware checks the HS256 signature, expiry, issue time, one-hour maximum age and user ID before querying MongoDB. It loads the current active user and assigns only id, name, email, role and organisation to `req.user`. A missing or invalid cookie, missing user or inactive account returns HTTP 401 with `{"success":false,"message":"Authentication required"}`. Database failures use the central error handler. Protected responses use `Cache-Control: no-store`.

Authentication establishes identity. Each future private operation still needs its role and organisation checks, plus CSRF protection for state changes. The middleware tests exercise the real current-user route. Run `TEST_MONGO_PORT=27018 TEST_REPLICA_PORT=27018 npm test -- tests/auth.middleware.test.js` from `backend/` against the replica set above.

## Phase 3 organisation management

[Import the Postman collection](../postman/QueueLess-Phase-3.postman_collection.json) or [follow the manual guide with URLs, JSON bodies and expected responses](../postman/Phase-3.md). Use the disposable replica set described above. Running all four folders signs out the current client and creates three users and two organisations.

| Module | Request | Behaviour |
|---|---|---|
| 3.1 Access control | Private GET and PATCH below | Missing session 401, customer or staff 403, unavailable or foreign record 404 |
| 3.2 Private profile | GET /api/v1/organisations/me | Returns the signed-in administrator’s active organisation, including owner, status and timestamps |
| 3.3 Edit profile | PATCH /api/v1/organisations/:id | Accepts a non-empty JSON subset of name, slug, address and description. Registration length and slug rules apply. Invalid changes return 400 and a taken slug returns 409 |
| 3.4 Directory | GET /api/v1/organisations?q=clinic&page=1&limit=20 | Optional case-insensitive literal search of name or slug. Maximum 100 search characters, page 1–10,000, limit 1–50. Defaults are page 1 and limit 20 |
| 3.4 Public profile | GET /api/v1/organisations/:id | Active profiles only. Malformed IDs return 400, missing or inactive records 404 |

Owner queries match the session’s organisation ID and user ID against the active record. PATCH requires the same ID in the path, accepts JSON and checks supplied browser origins. Public profiles contain only id, name, slug and any address or description. Treat these fields as public information. Listings include data.pagination with page, limit and total. Name and ID determine the order.

## Phase 4 staff management

[Import the Postman collection](../postman/QueueLess-Phase-4.postman_collection.json) or follow the [six-part manual guide](../postman/Phase-4.md) for setup, JSON bodies and expected errors. Run all folders in order with cookies enabled against a disposable database. The collection creates records and switches accounts.

Use `http://localhost:5000/api/v1` as the base URL. Send JSON on writes. Owner operations require the active organisation administrator’s login cookie.

| Module | Request or check | Result |
|---|---|---|
| 4.1 Invitation storage | Inspect the 4.2 response and run the model tests | 64 hexadecimal characters, 24-hour validity, SHA-256 digest stored, one pending invitation per organisation and address |
| 4.2 Issue | POST /invitations with `{"email":"sam.staff@example.org"}` | 201 with `data.token` and `data.invitation.id`. A duplicate returns 409. |
| 4.3 Preview | POST /invitations/validate with `{"token":"{{inviteToken}}"}` | 200 with organisation name and expiry. Unusable well-formed tokens return 410. |
| 4.4 Accept | POST /invitations/accept with token, name and password | 201 creates the staff account. Sign in separately through /auth/login. |
| 4.5 Manage | GET /staff, GET /invitations, PATCH /invitations/:id/revoke with `{}` | 200 for owner lists and successful revocation. Lists support page and limit (default 20, maximum 50). |
| 4.6 Permissions | Repeat owner requests under different sessions | 401 signed out, 403 staff or customer, 404 for another owner’s invitation ID |

**Handle the token privately.** Anyone with the token can accept the invitation. The owner receives it only at creation and must verify the recipient and deliver it securely. There is no email delivery or mailbox verification. Keep secrets out of URLs, screenshots and shared logs. Revoke and replace a lost token.

Acceptance needs transaction support from the [local replica set](#register-an-organisation-and-its-administrator). The server derives email, role and organisation and commits the claim and account together. Staff access requires an active organisation. Creation, preview and acceptance share 60 requests per IP per 15 minutes.

## Phase 5 queue management

Use the [Phase 5 Postman collection](../postman/QueueLess-Phase-5.postman_collection.json) or the [manual test guide](../postman/Phase-5.md). All routes below use the `/api/v1` prefix and require the session of an active organisation’s owner.

| Request | Input and result |
|---|---|
| POST /queues | Send name, prefix and optional description. Returns 201 with an active queue and a token counter of 1. |
| GET /queues | Query page and limit to list the organisation’s queues, newest first. Returns 200. |
| GET /queues/:id | Returns 200 with the requested queue in the owner’s organisation. |
| PATCH /queues/:id | Send at least one of name, description and prefix. Returns 200. |
| PATCH /queues/:id/status | Send `{"status":"paused"}` or `{"status":"active"}`. Returns 200. |

Prefix values are normalised to one to five uppercase ASCII letters and are unique per organisation. Duplicate prefixes return 409. Queue details and status use separate update routes. Inactive queues cannot be paused or resumed. Signed-out requests receive 401, staff and customers receive 403, and foreign queue IDs return 404. Customer discovery and token issuance are documented below. See Phase 7 for staff assignments.

## Phase 6 customer queue operations

Use the [Phase 6 Postman collection](../postman/QueueLess-Phase-6.postman_collection.json) or the [manual test guide](../postman/Phase-6.md). Paths use the `/api/v1` prefix. Join, detail, cancellation and history require a customer session.

| Request | Result |
|---|---|
| GET /queues/public | Public discovery of active queues in active organisations. Supports organisation ID, page and limit. |
| POST /queues/:id/join | Send `{}`. Returns 201 with the waiting entry and token. |
| GET /entries/:id | Returns the customer's entry, waiting position and token currently being served if one exists. |
| PATCH /entries/:id/cancel | Send `{}`. Cancels the signed-in customer's waiting entry. |
| GET /entries/my | Lists the customer's queue history, newest first. Supports page and limit. |

Joining requires a replica set or sharded cluster. The counter increment and entry insert commit together. MongoDB enforces unique token numbers per queue and one waiting or called entry per customer per queue. Rejected duplicates return 409 and leave the counter unchanged. The ticket retains its original prefix. Foreign entry IDs receive 404. A repeated cancellation returns 409.

Waiting position is one-based and derived from earlier waiting entries. It is null for any non-waiting status. Staff service actions and audit events are documented below. Position is read on request. The Socket.IO integration below provides live notifications.

## Phase 7 staff queue operations

Use the [Phase 7 Postman collection](../postman/QueueLess-Phase-7.postman_collection.json) or the [manual walkthrough](../postman/Phase-7.md). Paths use the `/api/v1` prefix. Owners assign active staff from their own organisation. Staff can operate only their assigned queues.

| Request | Access and result |
|---|---|
| PATCH /queues/:id/staff | Owner sends `{"staffIds":["<staff ID>"]}` to replace the assignment list. Send an empty array to clear it. |
| GET /queues/assigned | Staff lists assigned queues. |
| GET /queues/:id/entries | Assigned staff lists waiting entries in ascending token order. Supports pagination and status filtering. |
| POST /queues/:id/call-next | Assigned staff sends `{}` to call the earliest waiting ticket on an active queue. Returns a null entry if nobody is waiting and nobody is called. |
| PATCH /entries/:id/complete or /skip | Assigned staff sends `{}` to finish a called ticket. |
| GET /queues/:id/statistics | Assigned staff or owner reads lifetime status counts and the current ticket label. |
| GET /queues/:id/events | Assigned staff or owner reads paginated call, completion and skip events with their actor IDs and timestamps. |

A queue can serve one called ticket at a time. Pausing stops new calls and allows completion or skip of the current ticket. Invalid transitions and duplicate calls receive 409. A foreign or unassigned resource receives 404. Ticket changes and audit events commit together, so staff mutations require a replica set or sharded cluster. A stopped or unconfigured replica set prevents the full integration suite from running. Phase 8 adds live broadcasts for these writes.

The called-ticket constraint is installed at startup. If an existing database contains manually seeded data with multiple called tickets per queue, reconcile those records before migrating.

## Phase 8 Socket.IO integration

Use the [manual live-event walkthrough](../postman/Phase-8.md), [HTTP trigger collection](../postman/QueueLess-Phase-8.postman_collection.json) and [terminal listener](../backend/scripts/watch-live.js). Socket.IO shares the Express HTTP listener on `/api/v1/socket.io`. Browser clients use `withCredentials: true` and the configured `CLIENT_ORIGIN`. The existing login cookie authenticates the socket. Use the same hostname locally for HTTP and Socket.IO.

| Socket event | Payload or delivery |
|---|---|
| queue:subscribe and queue:unsubscribe | `{"queueId":"<queue ID>"}`. Access requires queue ownership, a staff assignment or a customer's waiting or called ticket. |
| organisation:subscribe and organisation:unsubscribe | `{"organisationId":"<organisation ID>"}`. Active owners and staff can subscribe to their own organisation. Staff receive updates only for assigned queues. |
| subscription:result | Reports subscription success or rejection when the client sends the event without an acknowledgement callback. |
| queue:updated | Queue ID, organisation ID, status and reason. Emitted after successful writes. |
| customer:position | The signed-in customer's entry ID, ticket, status, position and currently serving label. |

On reconnect, resubscribe and refresh the relevant REST view. Socket messages are best effort, with an in-memory adapter for a single backend instance. The reverse proxy must forward requests and WebSocket upgrades for `/api/v1/socket.io`. [Socket.IO client path options](https://socket.io/docs/v4/client-options/#path)

## Reset and load realistic demo data

For a clean local demonstration, stop the backend and confirm the database name in `backend/.env`. The command below **deletes the entire selected QueueLess database** and recreates it with fictional organisations, accounts, queues, tickets and audit events. It requires a MongoDB replica set. Keep `NODE_ENV` outside `production`.

```sh
cd backend
node --env-file-if-exists=.env scripts/seed-demo.js --confirm-reset queueless
```

Replace `queueless` with the exact database name in `MONGODB_URI` if yours differs. The script refuses a mismatch. It prints one newly generated password for all demo accounts. Save that password privately because it is only shown on this run. Admin logins are `admin1@example.test` through `admin3@example.test`. Staff logins are `staff01@example.test` through `staff14@example.test`, and customer logins are `customer01@example.test` through `customer30@example.test`.

The fictional data includes three organisations, fourteen queues, one assigned staff member per queue, seven tickets per queue, waiting and called tickets, completed tickets and matching audit events. The first two organisations each have five queues. Refresh or sign in again after the reset because previous account sessions refer to deleted users. Running the script again replaces the demo data and generates a new password.

## Phase 9 React frontend

Start the Express API using the setup above. Organisation registration, invitation acceptance, joining and serving need a [replica set](#register-an-organisation-and-its-administrator). In another terminal at the repository root, run

```sh
cd frontend
npm ci
npm run dev
```

Open [QueueLess](http://localhost:5173). The frontend defaults to `http://localhost:5000`. To change the API origin, copy `frontend/.env.example` to `frontend/.env`, set `VITE_API_ORIGIN` without a trailing slash or API path and restart Vite. Set the backend’s `CLIENT_ORIGIN` to the exact browser origin. Keep both URLs on the same site for the session cookie. Never put secrets in Vite variables.

### Walk through a queue

Use separate browser profiles for each account. Tabs in a single profile share the same login cookie.

1. **Admin** — Register an organisation and sign in. Open Staff, create an invitation and privately share the one-time code. Save it before leaving the page. QueueLess does not send email.
2. **Staff** — Choose Use a staff invitation, enter the code, set a name and password, then sign in.
3. **Admin** — Create a queue with a short prefix such as GP. Tick the staff member and save assignments. Manage shows totals by ticket status. Pause stops joins and new calls while allowing the current service to finish. Organisation opens the public profile editor.
4. **Customers** — Register two accounts. In each session, use Find a queue to search by name or slug. Open the organisation, join the same queue and keep each ticket visible. Check the positions are 1 and 2 on an empty queue.
5. **Staff** — Open the assigned queue and select Call next. The first customer should see “It’s your turn” and the second should move to position 1. Complete the first ticket, call the second and choose Skip. Check both histories. Rejoin and leave a waiting queue to verify cancellation.
6. **Public display** — Open Live board in a separate window. The shareable route `/display/:id` reads `GET /api/v1/queues/:id/display` every five seconds without requiring a login. Check the current token, queue status, waiting count and up to five previous calls. Customer and staff details stay private.

[Desktop sign-in](screenshots/login.png) · [Mobile ticket](screenshots/ticket.png) · [Staff counter](screenshots/staff.png)

### Client architecture and limitations

React Router selects the dashboard from the authenticated role. The Express API remains responsible for authorisation. Axios sends the HTTP-only cookie and restores the session via `/auth/me`. Zod checks form input before submission. The password limit is 72 UTF-8 bytes, with a 12-character minimum for new accounts. Tailwind utilities and shared CSS tokens handle responsive layouts.

The ticket, queue management and service screens subscribe to authorised queue rooms. Socket.IO reconnects trigger a new subscription and REST refresh. Periodic reads cover missed messages. The public display can lag by a polling interval. Ticket history uses the token and join time because labels can repeat across organisations. The web host must serve `index.html` on client routes for direct links and refreshes.

### Frontend tests

Run from `frontend/`. The first two commands need no API.

```sh
npm test
npm run build
```

For the browser workflow, point the running API at a disposable replica-set database and start Vite. The test creates users, an organisation, an invitation, a queue and tickets. It leaves these records in that database. Repeated runs can trigger the registration rate limit. Install the test browser once, then run

```sh
npx playwright install chromium
QL_TEST_URL=http://localhost:5173 npm run test:e2e
```

The test opens separate Chromium contexts and checks key screens at 320, 375, 768 and 1366 CSS pixels. Physical devices, Safari and Firefox still need verification.

## Verify

### Run all 179 tests with Docker

With both test ports unset, `npm test` runs 110 tests and skips 69 database checks. Use a dedicated local replica set for the full Phase 8 suite. You can leave Express stopped and `.env` unchanged.

#### 1. Create the test container once

On Ubuntu with Docker installed, use a free port 27018. If you already have the test container, go to step 4. If you already run a writable local test replica set on this port, go to step 3.

```bash
sudo systemctl start docker
sudo docker run -d --name queueless-test-mongo \
  -p 127.0.0.1:27018:27018 mongo:8.0 \
  mongod --replSet rs0 --bind_ip_all --port 27018
```

Wait for MongoDB to start, then initialise the new replica set once. Look for ok: 1. If the connection is refused, wait a few seconds and retry.

```bash
sudo docker exec queueless-test-mongo mongosh --port 27018 \
  --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27018"}]})'
```

#### 2. Check that MongoDB is ready

```bash
sudo docker exec queueless-test-mongo mongosh --port 27018 \
  --quiet --eval 'db.hello().isWritablePrimary'
```

If the result is false, wait a few seconds and repeat this check until it returns true.

#### 3. Run the full suite

From the project root, enter the backend directory. Skip the first line if already there.

```bash
cd backend
TEST_MONGO_PORT=27018 TEST_REPLICA_PORT=27018 npm test
```

Expect 14 files passed, 179 tests passed and none skipped. If 69 are skipped, check that both variables appear on the same line as npm test.

#### 4. Stop after testing and restart next time

```bash
sudo docker stop queueless-test-mongo
```

For the next run, start the retained container and repeat steps 2 and 3.

```bash
sudo docker start queueless-test-mongo
```

The tests create and drop randomly named databases on loopback without authentication. They ignore the application’s `MONGODB_URI`. The database-free health check simulates a successful ping.

If the container name is already in use, check `sudo docker ps -a --filter name=queueless-test-mongo`. For a running test container, resume at step 2. For a stopped one, use the start command in step 4. If MongoDB stays unavailable, inspect `sudo docker logs queueless-test-mongo`.

### Manual API checks

Start the backend before running these separate HTTP checks.

```sh
curl -i http://localhost:5000/api/v1/health
# 200 {"success":true,"message":"Service ready","data":{"database":"connected"}}

curl -i http://localhost:5000/api/v1/missing
# 404 {"success":false,"message":"Route not found"}

curl -i -H 'Content-Type: application/json' -d '{' http://localhost:5000/api/v1/health
# 400 {"success":false,"message":"Bad request"}
```

For an outage test, stop only a disposable test database after startup. Repeat the health request and expect HTTP 503 with `data.database` set to `unavailable`. Running `PORT=0 npm start` should exit with code 1 and identify PORT.

See the [technical report (Word)](QueueLess-Technical-Report.docx) for requirements, architecture and verified behaviour. The [development log](DEVELOPMENT.md) records test results and decisions by module.

## Git and GitHub workflow

Start each module on a short-lived branch such as `feature/staff-invitations`. Open a pull request into `backend` or, for frontend work, `frontend`. At a phase milestone, open a separate pull request from the integration branch into `main`. Review the changes before merging, retain the integration branch and synchronise local branches afterwards.

Use `type(scope): summary` for focused commits and pull request titles. The scope is optional. Choose `feat`, `fix`, `docs`, `test`, `refactor`, `chore` or `ci`. For example, `test(api): verify cross-organisation isolation`.

See the [contribution guide](CONTRIBUTING.md) for branch targets, first publication, command examples, secret checks, the pull request template and post-merge synchronisation.
