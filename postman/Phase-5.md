# Phase 5 — Queue management in Postman

Import the [Phase 5 collection](QueueLess-Phase-5.postman_collection.json). Start the [backend and a disposable MongoDB replica set](../documentation/README.md). The collection defaults to `http://localhost:5000/api/v1`. Run all eight folders together, in order, with Postman's cookie jar enabled. The run registers two independent owners and one customer, creates three queues and changes the active login. It signs out at the end. Test records remain in the database.
The verified Newman run completed 33 requests and 81 assertions with zero failures.

## Manual setup

Create two organisations through **POST** [Organisation registration](http://localhost:5000/api/v1/organisations). Use the first body below for Owner A. For Owner B change the email to `phase5-b@example.org` and the slug to `phase5-b`. Use fresh credentials or an empty test database.

```json
{"admin":{"name":"Queue Test Owner","email":"phase5-a@example.org","password":"Queue test only 2026!"},"organisation":{"name":"Queue Test Clinic","slug":"phase5-a"}}
```

Sign in through **POST** [Login](http://localhost:5000/api/v1/auth/login).

```json
{"email":"phase5-a@example.org","password":"Queue test only 2026!"}
```

Use the same hostname on every request to preserve the session cookie. Send writes as **Body → raw → JSON**. GET requests have no body. Below, save the queue ID as a local Postman variable called `queueId` or replace the placeholder manually.

## 5.1 Queue model

Use the creation request in 5.2. Inspect `data.queue` for the queue's ID, organisation ID, uppercase prefix, `status: "active"`, `nextTokenNumber: 1` and timestamps. MongoDB index enforcement and model validation are covered by `backend/tests/queue.test.js`.

## 5.2 Create a queue

**POST** [Create queue](http://localhost:5000/api/v1/queues)

```json
{"name":"General Consultation","description":"Ground floor reception","prefix":"gc"}
```

Expect **201** and save `data.queue.id`. Repeating the same prefix for the same organisation returns **409**. An extra field such as `organisation`, `status` or `nextTokenNumber` returns **400**. Prefixes accept one to five ASCII letters and are stored in uppercase.

## 5.3 List organisation queues

**GET** [Queue list](http://localhost:5000/api/v1/queues?page=1&limit=10)

Expect **200** with `data.queues` and `data.pagination` containing `page`, `limit` and `total`. Queues are newest first. The default page size is 20 and the maximum is 50. Try `limit=51` for **400**.

## 5.4 View queue details

**GET** `http://localhost:5000/api/v1/queues/{{queueId}}`

Expect **200** and the same ID in `data.queue.id`. A malformed ID returns **400**. A valid but unknown or foreign ID returns **404**.

## 5.5 Update queue details

**PATCH** `http://localhost:5000/api/v1/queues/{{queueId}}`

```json
{"name":"Main Consultation","description":"Reception desk A"}
```

Expect **200**. Verify that the prefix and token counter are unchanged. You may also update `prefix` to an unused value. A duplicate prefix returns **409** and the update leaves the record unchanged. An empty body or a direct `status` write returns **400**.

## 5.6 Pause and resume

**PATCH** `http://localhost:5000/api/v1/queues/{{queueId}}/status`

```json
{"status":"paused"}
```

Expect **200** and `data.queue.status` equal to `paused`. Repeat the request to check that the state remains paused. Resume using the same URL.

```json
{"status":"active"}
```

Expect **200** with status `active`. Sending `inactive` returns **400**. An already inactive record cannot be paused or resumed and returns **409**, covered by the backend suite.

## 5.7 Verify organisation authorisation

| Session | Request | Expected |
|---|---|---|
| Owner B | GET /queues | 200 with no Owner A queues |
| Owner B | POST /queues with the 5.2 body | 201 because prefixes are unique per organisation |
| Owner B | GET /queues/{{queueId}} using A’s ID | 404 |
| Owner B | PATCH /queues/{{queueId}} with the 5.5 body | 404 |
| Owner B | PATCH /queues/{{queueId}}/status with the 5.6 body | 404 |
| Staff or customer | GET /queues or POST /queues | 403 |
| Signed out | GET /queues | 401 |

Switch owners through the login endpoint. For the customer test, **POST** [Customer registration](http://localhost:5000/api/v1/auth/register) with `{"name":"Queue Customer","email":"phase5-c@example.org","password":"Queue test only 2026!"}`. Sign in with only that email and password. For a staff session, follow the [Phase 4 invitation and acceptance steps](Phase-4.md).

## 5.8 Verify all endpoints and persistence

Sign back in as Owner A and view the queue. Expect `Main Consultation`, `active` and `nextTokenNumber: 1` after the rejected changes. Finish with **POST** [Logout](http://localhost:5000/api/v1/auth/logout) and `{}`. Use the entire collection to verify all five endpoint methods and the access checks in sequence.
