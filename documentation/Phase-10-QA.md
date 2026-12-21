# QueueLess Phase 10 QA report

21 December 2026

## Results

All 193 local test executions passed. The browser total counts three scenarios on each of three engines. No application code changes were needed.

| Check | Result |
| --- | --- |
| Backend Vitest and Supertest | 180 passed across 15 files, none skipped |
| Frontend validation | 4 passed, none skipped |
| Playwright | 9 passed, none skipped |
| Vite production build | Passed in 48.88 seconds |

| Browser | API outage and keyboard retry | Session expiry | Five-session workflow |
| --- | --- | --- | --- |
| Chromium | Pass | Pass | Pass |
| Firefox | Pass | Pass | Pass |
| WebKit | Pass | Pass | Pass |

The first WebKit attempts failed before the browser opened. The successful run used the same browser binary with the missing Linux libraries available to its launcher. Vite reported ignored `use client` directives in React Router and Lucide dependencies. These warnings did not prevent the build.

## What the checks establish

- **Access control.** Registration, login, logout, role restrictions, staff assignments and organisation boundaries are exercised through the API. Socket tests cover room access, private position updates, reconnects and revoked permissions.
- **Queue integrity.** Parallel joins must issue distinct tokens. Duplicate joins must leave the counter consistent. Competing staff calls and conflicting completion and skip requests must produce a single valid transition. Failed audit writes must roll back the ticket change.
- **Demo reset.** A mismatched confirmation leaves a sentinel record intact. Two confirmed resets produce 47 users, 3 organisations, 14 queues with assigned staff, 7 tickets per queue and 70 audit events. The test checks an administrator credential, the next token number and the unique index for called tickets.
- **Browser recovery.** Playwright intercepts the session lookup to simulate an outage. The test retries by keyboard and verifies focus on the invalid email field. A separate case simulates a customer receiving HTTP 401 and checks the sign-in message.
- **Live workflow.** The owner, staff member, two customers and public board use separate sessions against the real API. Checks cover invitations, assignments, pausing and resuming, live queue positions, the public call, completion, skipping, cancellation, history and logout. Selected screens are checked for horizontal overflow at 320, 375, 768 and 1366 CSS pixels.

## Reproduce the run

1. Run `npm ci` in both `backend/` and `frontend/`. Use Node.js 22.22.1 or a compatible project version. Follow the [replica set instructions](TESTING.md#run-the-backend-suite-with-docker) to start a **disposable** MongoDB instance. The examples assume port 27018. The verification used MongoDB 8.0.16 on loopback.
2. In `backend/`, run the suite with both ports set. The tests create and drop isolated databases. Check the totals for skipped tests.

```sh
TEST_MONGO_PORT=27018 TEST_REPLICA_PORT=27018 npm test -- --maxWorkers=2 --testTimeout=30000 --hookTimeout=60000
```

3. In `frontend/`, run `npm test` and `npm run build`. Install the matching browser binaries with `npx playwright install chromium firefox webkit`. On Linux, use `npx playwright install-deps webkit` if required. This run used locally extracted Ubuntu libraries via a temporary copy of the WebKit launcher that retained `LD_LIBRARY_PATH`. The bundled launcher overwrote that variable. No system packages or installed browser files were changed. The missing packages were `libevent-2.1-7t64`, `libavif16`, `libmanette-0.2-0`, `libyuv0`, `libgav1-2` and `libhidapi-hidraw0`.
4. Start the API and Vite using the [local setup](SETUP.md). Use a disposable database name and matching client and API origins. The workflow creates records. Restart the API with a fresh database for each browser to reset registration limits and isolate test records.
5. From `frontend/`, run each command separately with `QL_CHROME` unset. Adjust the URL to the Vite port. Without `QL_TEST_URL`, Playwright skips these cases.

```sh
QL_TEST_URL=http://localhost:5173 npm run test:e2e -- --browser=chromium --workers=1
QL_TEST_URL=http://localhost:5173 npm run test:e2e -- --browser=firefox --workers=1
QL_TEST_URL=http://localhost:5173 npm run test:e2e -- --browser=webkit --workers=1
```

## Coverage limits

The workflow runs on Vite’s development server. The production build is checked separately. Emulated widths and Playwright WebKit leave physical touch devices and native Safari unverified. Screen-reader usability, sustained load, production cookies, HTTPS and hosted Socket.IO connectivity require separate checks.
