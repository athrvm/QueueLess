[Phase 8 Socket.IO integration — live-event steps and HTTP triggers](Phase-8.md)

[Phase 7 staff queue operations — requests, examples and test instructions](Phase-7.md)

[Phase 6 customer queue operations — requests, examples and test instructions](Phase-6.md)

[Phase 5 queue management — requests, examples and test instructions](Phase-5.md)

[Phase 4 staff management — requests, examples and test instructions](Phase-4.md)

# QueueLess Phase 3 – Postman test guide

[Import the collection](QueueLess-Phase-3.postman_collection.json) using **Postman → Import → Files**. Run all four folders in order, once, with the cookie jar enabled. No environment file is needed. The collection variable `baseUrl` defaults to `http://localhost:5000/api/v1`. Check that an active environment does not override it.

**Use a disposable database.** Follow the [local replica set setup](../README.md#register-an-organisation-and-its-administrator) and start the API. A standalone MongoDB server returns 503 on organisation registration. Each run clears the current test login, creates two organisations and three users, and leaves the records in that database. The collection uses random email addresses, slugs and a temporary password. Three registrations count towards the ten per IP per 15 minutes. If you hit 429, wait for the limit to reset.

The first folder sets `runId`, `demoPassword`, `orgA`, `orgB`, `ownerA` and `ownerB`. Run the entire collection in one pass so later requests share the values. The final folder signs out and checks public access. Expected result on a fresh test database is **29 requests and 68 passing assertions**. Expected 4xx responses count as successful tests.

## Manual setup

The remaining instructions are an alternative to the runner. Set `baseUrl` as above. Use **Body → raw → JSON** for POST and PATCH. Use no body for GET. Keep the same hostname and cookie jar. The fixed examples below are for a fresh database. If you repeat them, reuse the accounts or change their emails and slugs.

**POST** [Register organisation A](http://localhost:5000/api/v1/organisations)

```json
{
  "admin": {"name":"Asha Rai","email":"alpha@example.org","password":"Demo account 2026!"},
  "organisation": {"name":"Lotus Clinic","slug":"lotus-clinic","address":"Pune","description":"Clinic"}
}
```

**POST** [Register organisation B](http://localhost:5000/api/v1/organisations)

```json
{
  "admin": {"name":"Ravi Sen","email":"beta@example.org","password":"Demo account 2026!"},
  "organisation": {"name":"River College","slug":"river-college","address":"Mumbai","description":"College"}
}
```

Both return 201. From each response, copy **data.organisation.id** into Postman variables `orgA` and `orgB` respectively. The user ID is different.

**POST** [Register a customer](http://localhost:5000/api/v1/auth/register) → 201

```json
{"name":"Sam Rai","email":"customer@example.org","password":"Demo account 2026!"}
```

Registration does not log you in. To change accounts, **POST** [Login](http://localhost:5000/api/v1/auth/login) with the relevant email. Use `alpha@example.org`, `beta@example.org` or `customer@example.org`. A successful login returns 200 and replaces the session cookie.

```json
{"email":"alpha@example.org","password":"Demo account 2026!"}
```

To sign out, **POST** [Logout](http://localhost:5000/api/v1/auth/logout) with `{}` as JSON. Expect 200.

## 3.1 Access control

Access control runs on real requests and has no separate endpoint.

| Identity | Method and URL | Body | Expected |
|---|---|---|---|
| Signed out | GET [Private profile](http://localhost:5000/api/v1/organisations/me) | None | 401 |
| Customer | GET `{{baseUrl}}/organisations/me` | None | 403 |
| Customer | PATCH `{{baseUrl}}/organisations/{{orgA}}` | `{"name":"Denied"}` | 403 |
| Admin A | PATCH `{{baseUrl}}/organisations/{{orgB}}` | `{"name":"Denied"}` | 404 |

Sign in as B and check that its name is still River College. A foreign ID gets the same 404 as an unavailable record. See the Phase 4 guide to repeat the staff check using an invited account.

## 3.2 Private organisation details

Sign in as A. **GET** [My organisation](http://localhost:5000/api/v1/organisations/me) → 200. Repeat with `{{baseUrl}}/organisations/me?id={{orgB}}`. Both requests should return A. Check `Cache-Control: no-store`. Example response with abbreviated identifiers and timestamps:

```json
{
  "success":true,
  "message":"Organisation retrieved",
  "data":{"organisation":{
    "id":"<orgA>","name":"Lotus Clinic","slug":"lotus-clinic",
    "description":"Clinic","address":"Pune","owner":"<ownerA>",
    "isActive":true,"createdAt":"<timestamp>","updatedAt":"<timestamp>"
  }}
}
```

## 3.3 Update organisation details

Sign in as A. **PATCH** `{{baseUrl}}/organisations/{{orgA}}` with the following JSON. Use the actual organisation ID in place of `{{orgA}}` if you have not configured the variable.

```json
{
  "name":"Lotus Health Clinic",
  "address":"Shivajinagar, Pune",
  "description":"General consultations"
}
```

Expect 200, message `Organisation updated`, and the updated record under `data.organisation`. The original slug and owner remain unchanged. Send each of these separately to the same URL.

| Body or header | Expected response |
|---|---|
| `{}` or `{"owner":"other"}` or `{"isActive":false}` | 400 Invalid organisation changes |
| `{"slug":"river-college","name":"Denied"}` | 409 Organisation slug already taken |
| `{"name":"Denied"}` with header `Origin: https://untrusted.example` | 403 Origin not allowed |
| Form data in place of JSON, no Origin header | 415 Expected application/json |

Repeat GET /organisations/me. The clinic should still be called Lotus Health Clinic. Changes to the address and description appear publicly.

## 3.4 Public listing and discovery

Sign out first. Each request uses **GET** with no body.

| URL | Expected |
|---|---|
| [Browse organisations](http://localhost:5000/api/v1/organisations?page=1&limit=10) | 200, active organisations ordered by name then ID |
| [Search for Lotus](http://localhost:5000/api/v1/organisations?q=lotus&page=1&limit=10) | 200, name or slug matches |
| `{{baseUrl}}/organisations/{{orgA}}` | 200, public profile under data.organisation |
| [Invalid identifier](http://localhost:5000/api/v1/organisations/bad-id) | 400 |
| [Unknown identifier](http://localhost:5000/api/v1/organisations/000000000000000000000000) | 404 on the test database |
| [Invalid page size](http://localhost:5000/api/v1/organisations?limit=51) | 400 |

Example search response after the manual update:

```json
{
  "success":true,
  "message":"Organisations retrieved",
  "data":{
    "organisations":[{"id":"<orgA>","name":"Lotus Health Clinic","slug":"lotus-clinic","address":"Shivajinagar, Pune","description":"General consultations"}],
    "pagination":{"page":1,"limit":10,"total":1}
  }
}
```

Empty matches return 200 with an empty array and total 0. Neither public endpoint exposes owner, activity flags or timestamps. The runner searches by a unique generated slug, so its examples do not depend on the fixed manual names.
