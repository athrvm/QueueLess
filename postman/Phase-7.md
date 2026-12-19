# Phase 7 — Staff Queue Operations in Postman

Import the [Phase 7 collection](QueueLess-Phase-7.postman_collection.json) and run all eight folders in order with cookies enabled. Use the [local replica set and backend setup](../documentation/README.md) with a disposable MongoDB database. The base URL is `http://localhost:5000/api/v1`. The run creates an organisation, an owner, a staff account, two customers, three queues, tickets and audit events. It signs out when finished. The test records remain in the database.
Newman verified 48 requests and 65 assertions with zero failures.

## Manual setup

1. Register an organisation and sign in as its owner. Create a service queue and a separate concurrency queue with prefixes `SR` and `PR` using the [Phase 5 guide](Phase-5.md). Save their IDs as `queueId` and `parallelId`.
2. Invite a staff tester and accept the invitation using the [Phase 4 guide](Phase-4.md). Save the returned `data.user.id` as `staffId`.
3. While signed in as the owner, send **PATCH** `http://localhost:5000/api/v1/queues/{{queueId}}/staff` with the body below. Repeat for `parallelId`. Expect **200** with the assigned IDs. The request replaces the whole list. To clear it, send `{"staffIds":[]}`.

```json
{"staffIds":["{{staffId}}"]}
```

4. Register two customers and have each join both queues with `{}` using the [Phase 6 guide](Phase-6.md). Save the first queue's two entry IDs as `firstEntryId` and `secondEntryId`. On a fresh queue the labels are SR001 and SR002.
5. **POST** [Login](http://localhost:5000/api/v1/auth/login) with the staff tester’s email and password. Use the same hostname throughout to preserve the session cookie. Use **Body → raw → JSON** on every write.

## 7.1 List waiting customers

**GET** [Assigned queues](http://localhost:5000/api/v1/queues/assigned) → **200** with only queues assigned to the staff account.

**GET** `http://localhost:5000/api/v1/queues/{{queueId}}/entries?page=1&limit=10` → **200** with waiting entries in ascending ticket order. The response includes the customer's name and ID. Add `status=all` for history, or filter by `waiting`, `called`, `completed`, `skipped` or `cancelled`. Default page size is 20, maximum 50. An unassigned queue returns **404**.

## 7.2 Call next

**POST** `http://localhost:5000/api/v1/queues/{{queueId}}/call-next`

```json
{}
```

Expect **200** with SR001 as `data.entry.token`, `status: "called"` and `calledAt`. A second call while a ticket is being served returns **409**. A paused queue also returns **409**. An active queue with no waiting ticket and none in service returns **200** with `data.entry: null`.

## 7.3 Complete service

**PATCH** `http://localhost:5000/api/v1/entries/{{firstEntryId}}/complete`

```json
{}
```

Expect **200** with `status: "completed"` and `completedAt`. The next waiting ticket can now be called.

## 7.4 Skip a customer

Call next again to move SR002 to `called`. Then send **PATCH** `http://localhost:5000/api/v1/entries/{{secondEntryId}}/skip`.

```json
{}
```

Expect **200** with `status: "skipped"` and `skippedAt`. A skipped ticket stays in history. The customer can join again to receive a new ticket.

## 7.5 Validate transitions and permissions

| Request | Expected |
|---|---|
| Complete or skip a waiting, cancelled, completed or skipped entry | 409 with no state change |
| Call while the queue is paused or a ticket is already called | 409 |
| Complete or skip a called ticket after pausing | 200 |
| Staff calls an unassigned or foreign queue | 404 |
| Staff tries to assign staff, or customer tries to operate a queue | 403 |
| Owner assigns foreign, inactive or duplicate staff IDs | 400 |
| Signed-out request to a staff route | 401 |
| Staff mutation against standalone MongoDB | 503 |

To verify a cross-organisation case manually, create another organisation and use one of its queue IDs under the first staff session. Use the same URLs and bodies from 7.1–7.4.

## 7.6 View queue statistics

**GET** `http://localhost:5000/api/v1/queues/{{queueId}}/statistics` as assigned staff or the organisation owner. Expect **200**. After the walkthrough the response should include the following fields.

```json
{"counts":{"waiting":0,"called":0,"completed":1,"skipped":1,"cancelled":0},"total":2,"currentlyServing":null}
```

The counts cover the queue's full history. While a ticket is called, `currentlyServing` contains its label.

## 7.7 View audit history

**GET** `http://localhost:5000/api/v1/queues/{{queueId}}/events?page=1&limit=10` as assigned staff or the organisation owner. Expect **200**, with four events after the walkthrough. Newest first, the actions are `skipped`, `called`, `completed`, `called`. Check the actor in `performedBy` and the queue, entry, organisation and timestamp. Rejected operations do not generate an event.

## 7.8 Test invalid operations and concurrent requests

Run folder **7.8** as part of the full collection. It sends two simultaneous **POST** requests to `http://localhost:5000/api/v1/queues/{{parallelId}}/call-next`, both with `{}`. Expect one **200** with PR001 and one **409**. PR002 stays waiting and there is exactly one called event.

The backend suite also tests two different staff users calling next, a simultaneous complete versus skip, the database constraint on called entries and rollback when event persistence fails.

```bash
cd backend
TEST_REPLICA_PORT=27018 npm test -- tests/queue-operations.test.js
```
