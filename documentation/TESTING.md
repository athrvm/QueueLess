# Testing QueueLess

[Documentation](README.md) / Verification

The [dated QA report](Phase-10-QA.md) records 180 backend checks, four client checks and nine browser executions. Use the commands below to reproduce them. The [Postman index](../postman/README.md) covers manual API checks by workflow.

## Frontend tests

Run from `frontend/`. The first two commands need no API.

```sh
npm test
npm run build
```

Start the API against a disposable replica set and run Vite with the matching API origin. The workflow creates accounts and tickets. Use a fresh database and API process per engine to isolate records and rate limits.

```sh
npx playwright install chromium firefox webkit
QL_TEST_URL=http://localhost:5173 npm run test:e2e -- --browser=chromium --workers=1
```

Repeat with Firefox and WebKit using the lowercase engine names. Leave `QL_CHROME` unset for Playwright’s bundled browsers. Without `QL_TEST_URL`, the browser tests skip. See the [Phase 10 QA report](Phase-10-QA.md) for recovery tests, Linux dependencies and coverage limits.

## Run the backend suite with Docker

With both test ports unset, database-dependent checks are skipped. Use a dedicated local replica set for the full suite. You can leave Express stopped and `.env` unchanged.

### 1. Create the test container once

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

### 2. Check that MongoDB is ready

```bash
sudo docker exec queueless-test-mongo mongosh --port 27018 \
  --quiet --eval 'db.hello().isWritablePrimary'
```

If the result is false, wait a few seconds and repeat this check until it returns true.

### 3. Run the full suite

From the project root, enter the backend directory. Skip the first line if already there.

```bash
cd backend
TEST_MONGO_PORT=27018 TEST_REPLICA_PORT=27018 npm test
```

Expect 15 files and 180 tests with none skipped. If database tests are skipped, check that both variables appear on the same line as npm test.

### 4. Stop after testing and restart next time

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
