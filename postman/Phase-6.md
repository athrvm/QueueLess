# Phase 6 — Customer Queue Operations in Postman

Import the [Phase 6 collection](QueueLess-Phase-6.postman_collection.json). Use a disposable MongoDB replica set and start the backend as described in [README.md](../documentation/README.md). The Postman collection defaults to `http://localhost:5000/api/v1`. Run all nine folders together with cookies enabled. The run creates a test organisation, one owner, two customers, three queues and ticket records, then signs out. The test database retains the records.
Newman verified 40 API requests, including two parallel requests, and 53 assertions with zero failures.

## Manual setup

1. Create an organisation, sign in as the owner and create two active queues following the [Phase 5 guide](Phase-5.md). Use `{"name":"General Consultation","prefix":"GC"}` and `{"name":"Concurrent Test","prefix":"PC"}` with **POST** [Create queue](http://localhost:5000/api/v1/queues). Store their IDs as `queueId` and `parallelId`. Use fresh queues so their first tokens are GC001 and PC001.
2. **POST** [Logout](http://localhost:5000/api/v1/auth/logout) with `{}`. Create Customer A and B with **POST** [Register](http://localhost:5000/api/v1/auth/register), changing the name and email for B.

```json
{"name":"Customer A","email":"queue-customer-a@example.org","password":"Test account 2026!"}
```

3. Sign in as whichever customer the step requires with **POST** [Login](http://localhost:5000/api/v1/auth/login). Keep the hostname consistent and use the cookie jar. Send writes as **Body → raw → JSON**.

```json
{"email":"queue-customer-a@example.org","password":"Test account 2026!"}
```

## 6.1 QueueEntry model

After the first join, inspect `data.entry`. A new entry includes its ID, queue ID, organisation ID, ticket label and number, `status: "waiting"` and `joinedAt`. The database also links it to the authenticated customer. Postman checks the response. The backend tests verify the persisted identity, unique token index and duplicate rollback.

## 6.2 Discover and join

**GET** [Public queues](http://localhost:5000/api/v1/queues/public?page=1&limit=20) → **200** without a login. Optionally add `organisation={{orgId}}`. Only active queues in active organisations appear. Results omit the next token counter and customer data.

**POST** `http://localhost:5000/api/v1/queues/{{queueId}}/join` as Customer A.

```json
{}
```

Expect **201**. Save `data.entry.id` as `entryA`. Signed-out requests return **401**, staff or admins **403**, paused queues **409**, missing or inactive queues **404** and a deployment without transaction support **503**. Sending an extra field such as `customer` or `tokenNumber` returns **400**.

## 6.3 Atomic token generation

Sign in as B and send the same join request with `{}`. Expect **201** with GC002 on the fresh queue. Save the ID as `entryB`. The first ticket stays GC001 even if its queue prefix changes later.

## 6.4 Prevent duplicate active entries

Repeat the join as B. Expect **409**. Waiting and called entries both count as active. The same customer can join another queue and can rejoin this queue after cancellation, completion or a skip. A rejected duplicate leaves the counter unchanged.

## 6.5 Calculate position

**GET** `http://localhost:5000/api/v1/entries/{{entryB}}` as B. Expect **200** and `data.entry.position: 2`. Position is one-based and counts only lower-numbered waiting entries on the same queue. Position is `null` for a non-waiting entry.

## 6.6 View a customer token

The same **GET** returns GC002 and `currentlyServing: null` on a fresh queue. If a called entry exists, the field contains its ticket label. Staff controls for calling customers arrive in Phase 7. Trying **GET** on A's entry while signed in as B returns **404**.

## 6.7 Cancel an entry

**PATCH** `http://localhost:5000/api/v1/entries/{{entryA}}/cancel` as A.

```json
{}
```

Expect **200** with `status: "cancelled"` and a cancellation timestamp. Repeating the request returns **409**. Customer B receives **404** when trying to cancel A's entry. Sign in as B and check that B moves to position 1. A can rejoin and should receive GC003.

## 6.8 View queue history

**GET** [My entries](http://localhost:5000/api/v1/entries/my?page=1&limit=10) → **200** with `data.entries` and `data.pagination`. Only the signed-in customer's entries appear, newest first, including waiting and cancelled entries. Omit pagination for 20 per page. The maximum is 50.

## 6.9 Verify simultaneous joins

Run the **6.9** collection folder as part of the complete run. It sends two simultaneous join requests as B for the fresh parallel queue using Postman's `pm.sendRequest`. Expect one **201** with PC001 and one **409**. A then joins and receives PC002. For concurrent joins by several different customers, run the backend suite against the local replica set. The test asserts distinct consecutive ticket numbers and the saved counter.

```bash
cd backend
TEST_REPLICA_PORT=27018 npm test -- tests/entry.test.js
```
