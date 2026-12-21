# Run QueueLess locally

[Documentation](README.md) / Setup

Use Node.js 22.13 or later in the Node 22 series, npm and a **MongoDB replica set**. A standalone MongoDB server can pass the health check but cannot complete transactional workflows. Commands below use a POSIX shell.

## 1. Prepare MongoDB

If you already have a transaction-capable development database, skip to step 2 and use its URI. For a disposable instance with Docker, use the [single-node instructions](TESTING.md#run-the-backend-suite-with-docker) through the primary check. For a native installation with `mongod` and `mongosh`, leave this running in a separate terminal.

```sh
mongod --replSet rs0 --bind_ip 127.0.0.1 --port 27018 --dbpath "$(mktemp -d)"
```

Initialise that new database once in a second terminal. Repeat the second command until it prints `true`.

```sh
mongosh --port 27018 --eval 'rs.initiate({_id:"rs0",members:[{_id:0,host:"127.0.0.1:27018"}]})'
mongosh --port 27018 --eval 'db.hello().isWritablePrimary'
```

## 2. Configure the API

From the repository root, install the locked dependencies and generate a private signing secret.

```sh
cd backend
npm ci
test -f .env || cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set `JWT_SECRET` in `backend/.env` to the generated 64 hexadecimal characters. Keep an existing valid key. Set the remaining values as follows for the local replica set above.

```dotenv
NODE_ENV=development
MONGODB_URI=mongodb://127.0.0.1:27018/queueless_demo?replicaSet=rs0
PORT=5000
CLIENT_ORIGIN=http://localhost:5173
```

Exported shell variables override the file. Keep secrets out of Git and Vite. Start the API with `npm start`. Check `http://localhost:5000/api/v1/health` for HTTP 200 and a connected database. Stop with Ctrl+C.

## 3. Start React

Open another terminal at the repository root.

```sh
cd frontend
npm ci
npm run dev
```

Open [QueueLess](http://localhost:5173). The frontend defaults to `http://localhost:5000`. To change the API origin, copy `frontend/.env.example` to `frontend/.env`, set `VITE_API_ORIGIN` without a trailing slash or API path and restart Vite. Set the backend’s `CLIENT_ORIGIN` to the exact browser origin. Keep both URLs on the same site for the session cookie. Never put secrets in Vite variables.

## 4. Choose a walkthrough

For an empty database, follow [the registration workflow](#walk-through-a-queue). For a populated demonstration, use the optional reset below and follow [GP004 through service](DEMO.md). Use separate browser profiles because tabs share session cookies.

## Reset and load realistic demo data

For a clean local demonstration, stop the backend and confirm the database name in `backend/.env`. The command below **deletes the entire selected QueueLess database** and recreates it with fictional organisations, accounts, queues, tickets and audit events. It requires a MongoDB replica set. Keep `NODE_ENV` outside `production`.

```sh
cd backend
node --env-file-if-exists=.env scripts/seed-demo.js --confirm-reset queueless_demo
```

Replace `queueless_demo` with the exact database name in `MONGODB_URI` if yours differs. The script refuses a mismatch. It prints one newly generated password for all demo accounts. Save that password privately because it is only shown on this run. Admin logins are `admin1@example.test` through `admin3@example.test`. Staff logins are `staff01@example.test` through `staff14@example.test`, and customer logins are `customer01@example.test` through `customer30@example.test`.

The fictional data includes three organisations, fourteen queues, one assigned staff member per queue, seven tickets per queue, waiting and called tickets, completed tickets and matching audit events. The first two organisations each have five queues. Refresh or sign in again after the reset because previous account sessions refer to deleted users. Running the script again replaces the demo data and generates a new password.

Restart the API with `npm start` after seeding.

## Walk through a queue

Use separate browser profiles for each account. Tabs in a single profile share the same login cookie.

1. **Admin** — Register an organisation and sign in. Open Staff, create an invitation and privately share the one-time code. Save it before leaving the page. QueueLess does not send email.
2. **Staff** — Choose Use a staff invitation, enter the code, set a name and password, then sign in.
3. **Admin** — Create a queue with a short prefix such as GP. Tick the staff member and save assignments. Manage shows totals by ticket status. Pause stops joins and new calls while allowing the current service to finish. Organisation opens the public profile editor.
4. **Customers** — Register two accounts. In each session, use Find a queue to search by name or slug. Open the organisation, join the same queue and keep each ticket visible. Check the positions are 1 and 2 on an empty queue.
5. **Staff** — Open the assigned queue and select Call next. The first customer should see “It’s your turn” and the second should move to position 1. Complete the first ticket, call the second and choose Skip. Check both histories. Rejoin and leave a waiting queue to verify cancellation.
6. **Public display** — Open Live board in a separate window. The shareable route `/display/:id` reads `GET /api/v1/queues/:id/display` every five seconds without requiring a login. Check the current token, queue status, waiting count and up to five previous calls. Customer and staff details stay private.

[Desktop sign-in](screenshots/login.png) · [Mobile ticket](screenshots/ticket.png) · [Staff counter](screenshots/staff.png)

## Troubleshooting

| Symptom | Check |
|---|---|
| API refuses to start | Check the URI, signing key format, available port and elected primary. |
| Health succeeds but registration fails | Check that MongoDB runs as a replica set and the URI identifies that set. |
| Sign-in does not persist | Use localhost consistently for the browser and API. Match the exact origin including the port. |
| No staff queues appear | Confirm the invitation was accepted and the administrator saved the staff assignment. |
| Rate limit reached | Wait for the rate limit window. For automated checks use a fresh isolated API process. |
