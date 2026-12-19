# Phase 4 — Staff management in Postman

## Run all six folders

1. Start the [disposable MongoDB replica set and backend](../documentation/README.md#register-an-organisation-and-its-administrator). Use a test database. Standalone MongoDB cannot commit staff registration.
2. In Postman, choose **Import → Files** and select the [Phase 4 collection](QueueLess-Phase-4.postman_collection.json). The collection defines `baseUrl` as `http://localhost:5000/api/v1`. Remove conflicting environment overrides. No separate environment file is required.
3. Run the entire collection once, in order, with the cookie jar enabled. Temporary credentials, IDs and invitation tokens pass between requests through local run variables. Running folders separately loses those values.
4. Expect **49 requests and 111 passing assertions**. Expected 4xx responses are negative tests. The run clears the current login and leaves two organisations, four accounts and three invitation records in the test database. No emails are sent. Keep results private because response history can contain tokens.

Each run uses three of the ten registration attempts allowed per IP in 15 minutes. Invitation creation, validation and acceptance share a separate 60-request limit per IP per 15 minutes. Wait for the indicated retry time if you receive 429.

## Manual alternative

Use a fresh test database or unique email addresses and slugs. Select **Body → raw → JSON** on writes, including an empty object for logout and revocation. GET requests have no body. Keep the hostname consistent so Postman sends the login cookie. Replace the placeholders below manually or use local Postman variables. Never put a live token in a URL, shared variable, screenshot or exported collection.

### 4.1 Invitation records and token properties

There is no public endpoint for generating arbitrary invitation tokens. The owner creates a token through 4.2. Start with two independent organisations.

**POST** [Register an organisation](http://localhost:5000/api/v1/organisations) twice, once per body. Expect 201.

```json
{
  "admin": {"name":"Asha Rai","email":"alpha@example.org","password":"Demo account 2026!"},
  "organisation": {"name":"Lotus Clinic","slug":"lotus-clinic"}
}
```

```json
{
  "admin": {"name":"Ravi Sen","email":"beta@example.org","password":"Demo account 2026!"},
  "organisation": {"name":"River College","slug":"river-college"}
}
```

Record A's `data.organisation.id` as `orgA`. If these accounts already exist from Phase 3, use the existing credentials instead.

**POST** [Login](http://localhost:5000/api/v1/auth/login) → 200. Use this endpoint whenever the guide asks you to switch accounts.

```json
{"email":"alpha@example.org","password":"Demo account 2026!"}
```

After 4.2, inspect the response. The secret has 64 lower-case hexadecimal characters. Expiry is approximately 24 hours after creation. No token hash appears. To verify storage independently, run the backend model tests. Postman alone cannot inspect MongoDB indexes.

### 4.2 Create an invitation as owner A

**POST** [Create invitation](http://localhost:5000/api/v1/invitations)

```json
{"email":"sam.staff@example.org"}
```

Expected 201 with the following shape. Placeholders stand for generated values.

```json
{
  "success":true,
  "message":"Staff invitation created",
  "data":{
    "invitation":{
      "id":"<invitation ID>","email":"sam.staff@example.org","status":"pending",
      "expiresAt":"<timestamp>","createdAt":"<timestamp>"
    },
    "token":"<one-time secret>"
  }
}
```

Save `data.token` as `inviteToken` and `data.invitation.id` as `inviteId`. **The ID cannot be used as the token.** Give the secret privately to the intended recipient. If lost, revoke the pending invitation and create another. Repeat the request immediately to expect 409. A supplied role, organisation or expiry returns 400.

Create a second invitation with `{"email":"spare.staff@example.org"}`. Save its ID as `spareId` and its separate token as `spareToken` for 4.5.

### 4.3 Validate and check expiry

**POST** [Logout](http://localhost:5000/api/v1/auth/logout) with `{}` → 200. Preview does not require an account.

**POST** [Validate invitation](http://localhost:5000/api/v1/invitations/validate)

```json
{"token":"{{inviteToken}}"}
```

Expect 200 with `data.organisationName` equal to Lotus Clinic and `data.expiresAt`. A second preview also returns 200. A malformed token returns 400. A correctly formatted unknown, expired, accepted or revoked token returns 410. To check expiry manually use a separate unused invitation after its expiry time. The automated tests move a disposable record into the past so they do not need to wait 24 hours.

### 4.4 Accept and sign in

**POST** [Accept invitation](http://localhost:5000/api/v1/invitations/accept)

```json
{"token":"{{inviteToken}}","name":"Sam Rai","password":"Staff example 2026!"}
```

Expect 201 and `data.user` containing id, name, email, role `staff` and organisation equal to `orgA`. There is no automatic login. Replaying the token returns 410. Adding email, role or organisation to the body returns 400. If another account has claimed the email since issue, acceptance returns 409 and the attempted transaction leaves that account unchanged. A standalone MongoDB server returns 503 for an otherwise valid acceptance.

**POST** [Staff login](http://localhost:5000/api/v1/auth/login)

```json
{"email":"sam.staff@example.org","password":"Staff example 2026!"}
```

**GET** [Current user](http://localhost:5000/api/v1/auth/me) → 200. Verify the same staff ID, role and organisation. Neither response includes the password hash.

### 4.5 List staff, view history and revoke

Sign back in as A. The lists are ordered newest first. Default page size is 20 and maximum is 50. Both responses include `data.pagination` with page, limit and total.

| Request | Expected |
|---|---|
| GET [Staff directory](http://localhost:5000/api/v1/staff?page=1&limit=10) | 200. Find Sam under data.staff. Only id, name, email, isActive and createdAt are returned. |
| GET [Invitation history](http://localhost:5000/api/v1/invitations?page=1&limit=10) | 200. Find Sam as accepted and the spare address as pending. No token or hash is returned. |
| PATCH `http://localhost:5000/api/v1/invitations/{{inviteId}}/revoke` | Send `{}`. Expect 409 because the account already exists. |
| PATCH `http://localhost:5000/api/v1/invitations/{{spareId}}/revoke` | Send `{}`. Expect 200 and data.invitation.status equal to revoked. Repeating returns 409. |
| POST [Validate old token](http://localhost:5000/api/v1/invitations/validate) | Send `{"token":"{{spareToken}}"}`. Expect 410. |

Reissue by sending `{"email":"spare.staff@example.org"}` to POST /invitations again. Expect 201 and a different token. Store the new invitation ID as `replacementId` and token as `replacementToken`. Revoking an invitation does not disable an already created account.

### 4.6 Permissions and tenant isolation

Sign in as B with `{"email":"beta@example.org","password":"Demo account 2026!"}`. Use the URLs above and the new pending invitation from 4.5.

| Identity | Request | Body | Expected |
|---|---|---|---|
| Owner B | GET /staff and GET /invitations | None | 200. Neither list contains A's records. |
| Owner B | PATCH `http://localhost:5000/api/v1/invitations/{{replacementId}}/revoke` | `{}` | 404. A's invitation stays pending. |
| Recipient | POST /invitations/validate | `{"token":"{{replacementToken}}"}` | 200 after B's rejected attempt. Possession of the token permits preview. |
| Staff | GET /staff, GET /invitations and GET /organisations/me | None | 403 on each request. |
| Staff | POST /invitations | `{"email":"other@example.org"}` | 403. |
| Staff | POST /organisations | Organisation registration body from 4.1 | 403 while signed in as staff. |
| Customer | POST /invitations or PATCH /invitations/{{replacementId}}/revoke | Email body or `{}` respectively | 403. |
| Signed out | GET /staff or GET /invitations | None | 401. |

For the customer check, register with **POST** [Customer registration](http://localhost:5000/api/v1/auth/register) using `{"name":"Test Customer","email":"visitor@example.org","password":"Demo account 2026!"}`. Log in with only email and password. Finish by signing in as A, revoking the replacement with `{}` and logging out. This invalidates the remaining test secret.

## Automated checks

From `backend/`, with a disposable local replica set on port 27018, run:

```sh
TEST_REPLICA_PORT=27018 npm test -- tests/invitation.model.test.js tests/staff.test.js
```

These tests also cover duplicate creation, concurrent redemption and revocation, inactive membership, hashed storage, expiry, role injection and transaction rollback. They create and remove a randomly named local test database.
