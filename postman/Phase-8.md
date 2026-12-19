# Phase 8 — Socket.IO integration and live-event testing

Use a disposable MongoDB replica set and start the backend from `backend/` with `npm ci` and `npm start`. See the [README setup and full test procedure](../documentation/README.md).
Newman verified 28 HTTP requests and 31 assertions. Separate real Socket.IO client tests verified the live messages.

- Import the [Phase 8 HTTP trigger collection](QueueLess-Phase-8.postman_collection.json) to automatically verify the REST actions and snapshots. Run all four folders together with cookies enabled. The run creates an organisation, an owner, a staff account, two customers, a queue and tickets. Test records remain in the database.
- Use the [terminal listener](../backend/scripts/watch-live.js) or a separate Postman Socket.IO tab to observe live broadcasts. The HTTP collection checks the response to each action. The live listener and the backend integration tests check the socket messages.

## Prepare a queue for manual live testing

1. Create an organisation and a fresh active queue with prefix `LR`. Save its ID as `queueId` and the organisation ID as `organisationId`. See the [Phase 5 guide](Phase-5.md).
2. Accept a staff invitation and assign that staff account to the queue. See the [Phase 7 setup](Phase-7.md). Keep the owner and staff logins available for REST triggers.
3. Register Customer A and B. Sign in as A and join with **POST** `http://localhost:5000/api/v1/queues/{{queueId}}/join` and body `{}`. Save `data.entry.id` as `entryA`. Wait to join as B until at least one listener is subscribed. See the [Phase 6 guide](Phase-6.md).

### Option A — Watch from the terminal

From `backend/`, run the listener. These are example values. Replace the email and ID placeholders with your test data.

```bash
export QUEUELESS_EMAIL='customer-a@example.org'
export QUEUELESS_QUEUE_ID='<queueId>'
export QUEUELESS_ENTRY_ID='<entryA>'
read -rs -p 'Test account password: ' QUEUELESS_PASSWORD
printf '\n'
QUEUELESS_PASSWORD="$QUEUELESS_PASSWORD" node scripts/watch-live.js
unset QUEUELESS_PASSWORD
```

Open a second terminal for the assigned staff account. Set its email and the same queue ID. Leave `QUEUELESS_ENTRY_ID` unset so this account refreshes queue statistics on connection. For the owner’s organisation view, set `QUEUELESS_ORGANISATION_ID` to the organisation ID. The default server URL is `http://localhost:5000`. Set `QUEUELESS_URL` if your server uses a different origin.

The listener signs in over HTTP, keeps the cookie in memory and prints subscription replies, REST snapshots and events. It uses Socket.IO acknowledgements and prints the result of each subscription attempt. Check each result for `ok: true`. The listener still attempts the REST snapshot if a subscription is rejected. Press **Ctrl+C** to stop it. If your session expires, restart it so it can sign in again.

### Option B — Watch from Postman

1. Use **POST** [Login](http://localhost:5000/api/v1/auth/login) with the test account’s email and password. Read the session cookie from the response.
2. Create **New → Socket.IO**. Enter `ws://localhost:5000` and set **Settings → Handshake path** to `/api/v1/socket.io`. Use Socket.IO client version 4 if prompted. See [Postman Socket.IO settings](https://learning.postman.com/latest-v-12/docs/use/send-requests/protocols/websocket/add-details-websocket).
3. In **Headers**, set `Cookie` to `queueless_session=<value>` for this test session. Include only the cookie pair. Keep the value private and out of saved shared requests. Connect. The Socket.IO namespace is `/`.
4. In **Events**, listen for `subscription:result`, `queue:updated` and `customer:position`. In the message composer, send the event name with the JSON argument shown below. This Postman flow sends the event without an acknowledgement callback, so the server replies with `subscription:result`. Check for `ok: true` before triggering changes.
5. Leave the live tab open and use a separate HTTP tab to run the REST action. Create distinct live tabs for an assigned staff member and a customer if comparing deliveries.

## 8.1 Shared HTTP listener

**GET** [API health](http://localhost:5000/api/v1/health) should return **200** while the database is ready. The Socket.IO connection uses the same host and port with the path `/api/v1/socket.io`. The path matches the existing session cookie scope. WebSocket and HTTP polling are covered by the Node tests.

## 8.2 Connection authentication

Try connecting with a valid login cookie. Expect **Connected**. Then open a fresh live tab without a cookie and try again. Expect a connection error. An expired cookie or a disabled account is rejected. Connections carrying an explicit browser Origin must match `CLIENT_ORIGIN`. Signing out over HTTP disconnects sockets using the cookie sent with that logout request.

## 8.3 Queue rooms

Send the `queue:subscribe` event with this argument. Replace the placeholder with a real queue ID.

```json
{"queueId":"{{queueId}}"}
```

Expect `{"ok":true,"queueId":"..."}` for the owner, assigned staff or a customer with their own waiting or called ticket in that queue. Try a foreign queue, an unassigned staff account or a customer who has yet to join. Expect `{"ok":false,"code":"FORBIDDEN"}`. A malformed ID returns `INVALID_INPUT`. Send `queue:unsubscribe` with the same argument to leave.

## 8.4 Organisation rooms

Send `organisation:subscribe` as the active organisation’s owner or staff member.

```json
{"organisationId":"{{organisationId}}"}
```

Expect `ok: true`. Owners receive queue updates for their organisation, and staff receive updates only for assigned queues. Customers and users from another organisation receive `FORBIDDEN`. Send `organisation:unsubscribe` with the same argument to leave. A socket subscribed to both eligible rooms receives a single copy.

## 8.5 Broadcast queue updates

Trigger each action while an eligible listener watches `queue:updated`. Send JSON on writes.

| HTTP trigger | Body | Expected reason |
|---|---|---|
| Customer B **POST** `/queues/{{queueId}}/join` | `{}` | `joined` |
| Assigned staff **POST** `/queues/{{queueId}}/call-next` | `{}` | `called` |
| Assigned staff **PATCH** `/entries/{{entryA}}/complete` | `{}` | `completed` |
| After calling B, assigned staff **PATCH** `/entries/{{entryB}}/skip` | `{}` | `skipped` |
| Customer A rejoins, saves the new `data.entry.id` as `entryARejoined` and sends **PATCH** `/entries/{{entryARejoined}}/cancel` while waiting | `{}` | `cancelled` |
| Owner **PATCH** `/queues/{{queueId}}/status` | `{"status":"paused"}` | `paused` |
| Owner **PATCH** `/queues/{{queueId}}/status` | `{"status":"active"}` | `resumed` |

Queue creation, detail edits and assignment writes also produce the reasons `created`, `updated` and `assignments_changed`. Queue payloads contain only the queue ID, organisation ID, current queue status and reason.

```json
{"queueId":"<queue ID>","organisationId":"<organisation ID>","status":"active","reason":"called"}
```

Repeat a call while a ticket is in service. Expect **409** and no new broadcast. Notifications occur after successful database operations.

## 8.6 Deliver private customer positions

Have B join the queue, save B’s entry ID and subscribe from B’s live client. Verify B starts at position 2 using **GET** `/entries/{{entryB}}`. When staff calls A, B should receive:

```json
{"queueId":"<queue ID>","entryId":"<B entry ID>","token":"LR002","status":"waiting","position":1,"currentlyServing":"LR001"}
```

A receives an update for A’s own ticket, with status `called` and `position: null`. Staff receive the queue update. The private event goes only to the customer who owns that entry. On completion, skip or cancellation, the affected customer can receive their final status before losing access to the queue room. Pausing or resuming keeps active customers subscribed.

## 8.7 Reconnect and refresh

1. Disconnect an eligible live client and make a REST change from a separate session.
2. In Postman, click **Connect** again with a valid cookie, resend your subscription events and check for `ok: true`. The terminal listener resends subscriptions on each connection, including automatic reconnects after a transport interruption. If you stopped it with **Ctrl+C**, start it again.
3. Read **GET** `/entries/{{entryB}}` as Customer B, or **GET** `/queues/{{queueId}}/statistics` as assigned staff or the owner. Use an entry that belongs to the connected customer. Confirm the state reflects the change made while disconnected.
4. Trigger another write and verify live updates resume. Socket delivery is best effort on a single backend instance. REST provides the current state after a gap.

## 8.8 Verify with multiple clients

Keep owner, assigned staff, customer A and customer B sockets open. Optionally connect a staff account from a second organisation. Repeat the actions above. Expect eligible staff and the owner to see a shared queue update, each customer to see only their own position or status, and the second organisation to receive no update. Remove a staff assignment as owner and check that the removed staff account stops receiving queue updates without needing to disconnect.

The automated live tests use real Socket.IO clients with both supported transports. Run them with the test replica set on port 27018:

```bash
cd backend
TEST_REPLICA_PORT=27018 npm test -- tests/realtime.test.js
```
