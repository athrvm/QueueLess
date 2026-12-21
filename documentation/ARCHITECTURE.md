# Application architecture

[Documentation](README.md) / Architecture

QueueLess is a modular monolith. One Node.js HTTP server hosts Express and Socket.IO. Both use the same account and session rules. A single deployment unit keeps the queue transaction inside one service boundary.

## Request paths

```mermaid
flowchart TD
    A[React role dashboards] -->|Axios with cookie| B[Express routes]
    P[Public display] -->|5 second poll| D[Restricted display endpoint]
    B --> C[Validation and session checks]
    C --> S[Organisation and queue services]
    D --> S
    S --> M[Mongoose models]
    M --> DB[(MongoDB replica set)]
    S -->|After commit| W[Socket.IO server]
    W -->|Authorised rooms| A
```

| Concern | Source | Responsibility |
| --- | --- | --- |
| Navigation and session | [main.jsx](../frontend/src/main.jsx) | Restore the current user, select the role workspace and separate the public route. |
| Customer experience | [Customer.jsx](../frontend/src/Customer.jsx) | Discover organisations, join a queue, track a ticket and display public calls. |
| Administration and service | [Work.jsx](../frontend/src/Work.jsx) | Manage assignments, view queue counts and perform staff actions. |
| Networking | [api.js](../frontend/src/api.js) | Send credentialed requests, handle expired sessions and refresh on reconnect. |
| Server boundary | [app.js](../backend/src/app.js) and [server.js](../backend/src/server.js) | Configure middleware, routing, database startup and the shared listener. |
| Business rules | [Services](../backend/src/services) | Enforce role, tenant, assignment and state checks before writes. |
| Live delivery | [realtime.js](../backend/src/sockets/realtime.js) | Authenticate clients and check access when subscribing and delivering updates. |

## From joining to a call

```mermaid
sequenceDiagram
    participant C as Customer
    participant A as Express API
    participant D as MongoDB
    participant S as Staff
    participant W as Socket.IO
    C->>A: Join an active queue
    A->>D: Increment counter and create waiting entry
    D-->>A: Commit
    A-->>C: Return ticket and position
    C->>W: Subscribe with session and queue ID
    S->>A: Call next
    A->>D: Claim first waiting entry and write audit event
    alt Commit succeeds
        D-->>A: Called ticket
        A-->>S: Success
        A->>W: Publish committed changes
        W-->>C: Queue update and private position
    else Competing call
        A-->>S: Conflict
    end
```

The sequence shows logical dependencies. The HTTP response and socket delivery can arrive in either order. The database is authoritative. A reconnect triggers a new subscription and REST refresh because missed events are not replayed.

## Security boundaries

The server verifies the session and active account. A route parameter identifies a resource but grants no permission. Administrators act inside their own organisation. Staff also need an assignment. Customers manage their own entries. The board reads a limited public payload without joining private rooms.

A JWT is carried in an HttpOnly cookie. Passwords use bcrypt. Zod validates input on the server and supports early form feedback in React. CORS and rate limits complement these checks. The public board trades up to one polling interval of delay for a simple unauthenticated read path.

[Data guarantees](DATABASE.md) · [HTTP and Socket.IO reference](API.md) · [Verification](TESTING.md)
