# QueueLess

![MongoDB](https://img.shields.io/badge/MongoDB-116956?style=flat&logo=mongodb&logoColor=white) ![Express](https://img.shields.io/badge/Express-283D3B?style=flat&logo=express&logoColor=white) ![React](https://img.shields.io/badge/React-126080?style=flat&logo=react&logoColor=white) ![Node.js](https://img.shields.io/badge/Node.js-39703D?style=flat&logo=nodedotjs&logoColor=white) ![Socket.IO](https://img.shields.io/badge/Socket.IO-344054?style=flat&logo=socketdotio&logoColor=white)

**Virtual queues for clinics, service desks and other organisations** · Built by Atharva

QueueLess is a **MERN stack** application that lets customers join a queue from their phone, see how many people are ahead and know when to return. Staff call the next ticket from a shared counter. Each organisation manages its own queues and staff.

[See the demo](documentation/DEMO.md) · [Architecture](#architecture-and-technology) · [Engineering challenges](#engineering-challenges) · [Run locally](#run-locally) · [Test results](#verification) · [Code0](#how-i-used-code0) · [Technical report (PDF)](documentation/reports/QueueLess-Technical-Report.pdf)

## One call, three views

At Riverside Family Clinic, GP003 is being served. GP004 is first in line. Staff finish GP003 and select **Call next**. The customer sees the change on their phone, and the public board shows the ticket number without revealing a name.

<table>
<tr><th width="57%">Staff counter before the call</th><th>GP004 waiting</th><th>GP004 called</th></tr>
<tr><td><img src="documentation/screenshots/counter.png" alt="Staff serving GP003 with GP004 first in the waiting list"></td><td><img src="documentation/screenshots/waiting.png" alt="GP004 at position one"></td><td><img src="documentation/screenshots/called.png" alt="GP004 is called to the counter"></td></tr>
</table>

[Public board after the call](documentation/screenshots/board-called.png) · [Admin dashboard](documentation/screenshots/admin.png) · [All screenshots and demo accounts](documentation/DEMO.md)

## What each person can do

| Role | Workflow |
| --- | --- |
| Customer | Search organisations, join open queues, follow live positions, leave a waiting queue and review past tickets. |
| Organisation administrator | Edit the organisation profile, invite staff, assign queues, pause or resume service and review counts. |
| Assigned staff | See waiting customers in ticket order, call the next person, complete service or skip a ticket. |
| Public visitor | Open a shared board to see the current token, recent calls, waiting count and queue status. |

## Architecture and technology

QueueLess runs one Express application. React sends REST requests for reads and writes. Authenticated Socket.IO clients receive updates after successful changes. The public board polls a restricted endpoint every five seconds.

```mermaid
flowchart LR
    R("React client") -->|REST| E("Express API")
    B("Public board") -->|5s poll| E
    E -->|Access checks| S("Queue services")
    S -->|Mongoose| M[("MongoDB replica set")]
    S -->|After commit| I("Socket.IO")
    I -->|Live updates| R

    classDef client fill:#E6F5EF,stroke:#357C68,color:#103F37,stroke-width:1.5px
    classDef server fill:#103F37,stroke:#103F37,color:#FFFFFF,stroke-width:1.5px
    classDef storage fill:#FFF2CE,stroke:#BC8B29,color:#50390B,stroke-width:1.5px
    class R,B client
    class E,S,I server
    class M storage
```

| Layer | Tools and decisions |
| --- | --- |
| Client | React, Vite, React Router, Tailwind CSS and Axios |
| Server | Node.js, Express, Zod, Helmet, CORS and request rate limits |
| Identity | bcrypt password hashes and JWT sessions in HttpOnly cookies |
| Data | MongoDB and Mongoose with transactions and unique indexes |
| Verification | Vitest, Supertest, Node’s test runner, Playwright and Postman |

## Engineering challenges

### What if two customers join at the same time?

The [join service](backend/src/services/entry.service.js) reserves a number by incrementing the queue counter and saves the ticket in the same transaction. A unique index prevents duplicate numbers within a queue. If the same customer submits twice, the rejected transaction rolls back its increment.

### What if two staff members select Call next?

The service claims the earliest waiting ticket and records the staff action in one transaction. A partial unique index allows only one called ticket per queue. The [concurrency test](backend/tests/queue-operations.test.js) checks for one HTTP 200, one HTTP 409 and a single audit event. A separate test confirms that a failed audit write leaves the ticket waiting.

### What if a customer loses their connection?

A customer could miss their call while offline. On reconnect, the [React client](frontend/src/api.js) resubscribes and fetches the current state over REST. The [live integration tests](backend/tests/realtime.test.js) cover reconnection, private position updates and revoked access.

[Request sequence](documentation/ARCHITECTURE.md) · [Database relationships and ticket lifecycle](documentation/DATABASE.md)

## Run locally

Use Node.js 22.13+ in the 22.x series, npm and a **MongoDB replica set**. Organisation registration and queue operations use transactions. The [setup guide](documentation/SETUP.md) includes MongoDB and Docker instructions.

```sh
git clone https://github.com/athrvm/QueueLess.git
cd QueueLess/backend
npm ci
test -f .env || cp .env.example .env
node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
```

Set `JWT_SECRET` in `backend/.env` to the generated value. Set `MONGODB_URI` to your development replica set. For the guide’s local instance, use `mongodb://127.0.0.1:27018/queueless_demo?replicaSet=rs0`. Start the API with `npm start` in `backend/`.

In a second terminal, from the repository root, run

```sh
cd frontend
npm ci
npm run dev
```

Open [localhost:5173](http://localhost:5173). [Register from scratch](documentation/SETUP.md#walk-through-a-queue) or [load fictional demo data](documentation/SETUP.md#reset-and-load-realistic-demo-data) into a disposable database. **The optional seed command erases the selected database.** Use separate browser profiles for each role.

## Verification

The 21 December 2026 local QA run passed **193 test executions** with no skips. Three browser scenarios ran once per engine.

| Backend | Frontend validation | Chromium | Firefox | WebKit | Vite build |
| --- | --- | --- | --- | --- | --- |
| 180/180 | 4/4 | 3/3 | 3/3 | 3/3 | Passed |

[Reproduce the tests](documentation/TESTING.md) · [Read the QA report](documentation/Phase-10-QA.md) · [Import Postman collections](postman/README.md)

## How I used Code0

I used the Code0 VS Code extension with Codex as the provider for three reviews. The checks below are separate from the extension’s suggestions. The [activity record](documentation/CODE0.md) identifies the Codex-assisted follow-up work and links to the source and tests.

| Review | What Code0 helped identify | Verification and outcome |
| --- | --- | --- |
| Session restoration | The client must send the session cookie and request the current user after refresh. | Login, middleware and logout tests checked the session lifecycle. Axios uses `withCredentials`. |
| Live event walkthrough | The cancellation example referenced a ticket variable that had never been set. | Comparing the listener and live tests clarified reconnection and corrected the Postman walkthrough. |
| Two simultaneous calls | The transaction and partial unique index protect different parts of the operation. | Concurrent calls produced one HTTP 200 and one 409. A failed audit write left the ticket waiting. |

## Scope and limitations

QueueLess runs locally. Staff invitations use a code shared privately. Socket.IO runs on one server and does not replay missed events. Reconnecting clients fetch current state. The public board can lag by one polling interval. Physical devices, native Safari, screen readers, sustained load and hosted operation remain unverified.

[Documentation index](documentation/README.md) · [API reference](documentation/API.md) · [Development history](documentation/DEVELOPMENT.md) · [Git workflow](documentation/CONTRIBUTING.md)
