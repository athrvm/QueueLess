# QueueLess

The backend supports database readiness checks, customer and organisation registration, login, current-user retrieval and logout. Owners can manage their organisation profile. Active organisations are publicly searchable. Staff invitations and queue operations are pending.

## Run locally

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

[Import the Postman collection](postman/QueueLess-Phase-3.postman_collection.json) or [follow the manual guide with URLs, JSON bodies and expected responses](postman/README.md). Use the disposable replica set described above. Running all four folders signs out the current client and creates three users and two organisations.

| Module | Request | Behaviour |
|---|---|---|
| 3.1 Access control | Private GET and PATCH below | Missing session 401, customer or staff 403, unavailable or foreign record 404 |
| 3.2 Private profile | GET /api/v1/organisations/me | Returns the signed-in administrator’s active organisation, including owner, status and timestamps |
| 3.3 Edit profile | PATCH /api/v1/organisations/:id | Accepts a non-empty JSON subset of name, slug, address and description. Registration length and slug rules apply. Invalid changes return 400 and a taken slug returns 409 |
| 3.4 Directory | GET /api/v1/organisations?q=clinic&page=1&limit=20 | Optional case-insensitive literal search of name or slug. Maximum 100 search characters, page 1–10,000, limit 1–50. Defaults are page 1 and limit 20 |
| 3.4 Public profile | GET /api/v1/organisations/:id | Active profiles only. Malformed IDs return 400, missing or inactive records 404 |

Owner queries match the session’s organisation ID and user ID against the active record. PATCH requires the same ID in the path, accepts JSON and checks supplied browser origins. Public profiles contain only id, name, slug and any address or description. Treat these fields as public information. Listings include data.pagination with page, limit and total. Name and ID determine the order.

## Verify

Run `npm test` in `backend/` for the database-free suite. The successful health ping is simulated. For all 27 integration tests, run `TEST_MONGO_PORT=27018 TEST_REPLICA_PORT=27018 npm test` against the local replica set above. The suites create and drop randomly named databases on loopback without authentication. They do not use the application's MONGODB_URI.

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
