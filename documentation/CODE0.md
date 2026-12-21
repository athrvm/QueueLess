# Code0 development experience

I used the Code0 extension for VS Code with Codex selected as the provider to review QueueLess before React integration. I asked Code0 to trace existing behaviour and identify problems in the testing guide. I kept the review findings separate from the follow-up source checks, test run and documentation edits carried out with Codex.

## 1. Trace authentication for React integration

**Task.** I asked Code0 to trace login, `GET /api/v1/auth/me` and logout, then turn the findings into a React integration checklist.

**How Code0 helped.** It followed the routes through the controller, authentication middleware and session utility. It identified the HttpOnly session cookie, the need to include credentials on API requests and the current-user endpoint the client can use to restore a session after refresh.

**Separate verification.** The follow-up checked the [authentication controller](../backend/src/controllers/auth.controller.js), [middleware](../backend/src/middleware/auth.middleware.js) and [session utility](../backend/src/utils/session.js). The login, middleware and logout tests exercised cookie issuance, authenticated requests and rejection after logout.

**Outcome.** The original plan called for credentialed requests. The [implemented Axios client](../frontend/src/api.js) uses `withCredentials: true`, restores the user via `GET /auth/me` and clears client user state after successful logout. The API remains responsible for checking the active account and permissions.

## 2. Review the Socket.IO test walkthrough

**Task.** I asked Code0 to compare the [Phase 8 walkthrough](../postman/Phase-8.md) with the Socket.IO handlers and terminal listener, focusing on the connection path, subscription arguments, event names and reconnection.

**How Code0 helped.** It confirmed the path `/api/v1/socket.io`, the subscription arguments and the event names. It found that the cancellation example used a variable the walkthrough had never set. It also pointed out that the terminal listener still attempts a REST snapshot when a subscription is rejected, and that manually reconnecting in Postman differs from an automatic reconnect in the listener.

**Separate verification.** The follow-up checked the [Socket.IO handlers](../backend/src/sockets/realtime.js) and [terminal listener](../backend/scripts/watch-live.js). The [live integration suite](../backend/tests/realtime.test.js) exercised subscription replies, private position updates and reconnecting with real clients.

**Outcome.** The walkthrough now names the rejoined ticket used for cancellation, distinguishes Postman's `subscription:result` event from the terminal listener's acknowledgement, and explains how to resume a manual or automatic connection.

## 3. Trace simultaneous calls by assigned staff

**Task.** I asked Code0 to explain what happens when two assigned staff members call the next ticket at the same time, including the database constraint and audit write.

**How Code0 helped.** It located the [call handler and transaction](../backend/src/services/queue-operations.service.js#L81), the [partial unique index](../backend/src/models/QueueEntry.js#L21) and the [concurrent-call test](../backend/tests/queue-operations.test.js#L126). It traced how the transaction selects the lowest-numbered waiting ticket, changes its status and records the staff actor in an audit event using the same session. The index allows at most one called ticket per queue.

**Separate verification.** The concurrency test sends two requests as different assigned staff members. It checks for one HTTP 200 and one HTTP 409, with the first ticket called, the second still waiting and exactly one audit event. A direct attempt to mark the second ticket called separately verifies the database constraint. The test determines the resulting queue state and leaves the identity of the winning staff member unspecified. The [rollback test](../backend/tests/queue-operations.test.js#L207) separately checks that an audit write failure leaves the ticket waiting.

**Outcome.** The staff UI can treat HTTP 409 from a competing call as a signal to refresh the current ticket. The verification also gives me a concrete way to explain why the audit record and ticket state commit together.

## Reproduce the verification

With a disposable MongoDB replica set running on port 27018, run these commands from the project root. Use the replica set port from your own setup if it differs.

```bash
cd backend
TEST_MONGO_PORT=27018 TEST_REPLICA_PORT=27018 npm test -- \
  tests/login.test.js tests/auth.middleware.test.js \
  tests/logout.test.js tests/realtime.test.js
TEST_REPLICA_PORT=27018 npm test -- tests/queue-operations.test.js
```

The separate repository runs passed **55 tests across the four authentication and Socket.IO files** and **all 10 staff queue operations tests**.

## Independent review walkthrough

These are reproducible checks for a reviewer. The recorded results above come from the assisted verification runs.

1. **Session.** Sign in and refresh the page. In the browser network panel, check that `GET /api/v1/auth/me` returns the signed-in account. Sign out and repeat the request. It should return HTTP 401. Do not copy the cookie into a screenshot.
2. **Live updates.** Open the [demonstration](DEMO.md) in separate profiles. Disconnect the customer browser, complete GP003 and call GP004 as staff. Restore connectivity. Check that the customer resubscribes and sees the current ticket after the REST refresh.
3. **Concurrent calls.** Read the two-staff test and its assertions before running the focused command above. Check the two responses, the second waiting ticket and the single audit event. The test does not depend on which staff member wins.
