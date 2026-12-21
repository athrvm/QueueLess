# Data model and queue integrity

[Documentation](README.md) / MongoDB

Six [Mongoose models](../backend/src/models) store identity, membership, queue configuration, individual visits and staff actions. The diagram shows logical references. Customers can visit queues across organisations without belonging to any of them.

```mermaid
erDiagram
    ORGANISATION ||--o{ QUEUE : offers
    USER ||--o| ORGANISATION : owns
    ORGANISATION o|--o{ USER : employs
    ORGANISATION ||--o{ STAFF_INVITATION : issues
    USER ||--o{ STAFF_INVITATION : creates
    USER }o--o{ QUEUE : assigned
    QUEUE ||--o{ QUEUE_ENTRY : contains
    USER ||--o{ QUEUE_ENTRY : joins
    QUEUE_ENTRY ||--o{ QUEUE_EVENT : records
    USER ||--o{ QUEUE_EVENT : performs
```

| Model | What it records |
| --- | --- |
| User | Normalised email, password hash, role, active flag and optional organisation. |
| Organisation | Unique slug, owner and public profile. |
| StaffInvitation | Organisation, invited address, token hash, inviter, expiry and status. |
| Queue | Organisation, assigned staff, prefix, next number and service status. |
| QueueEntry | One visit with a customer, queue, organisation, immutable prefix and number, state and timestamps. |
| QueueEvent | Staff actor, entry, queue, organisation, action and timestamp for calls, completions and skips. |

## Ticket lifecycle

```mermaid
stateDiagram-v2
    [*] --> waiting
    waiting --> called : Staff call next
    waiting --> cancelled : Customer leaves
    called --> completed : Service ends
    called --> skipped : Staff skip
    completed --> [*]
    skipped --> [*]
    cancelled --> [*]
```

Only earlier **waiting** tickets count towards a position. A called ticket appears separately. A skipped entry is terminal. A new visit gets a new ticket. Pausing a queue stops joins and new calls while allowing the current service to finish.

## Why concurrent requests stay consistent

| Risk | Enforcement |
| --- | --- |
| Two joins receive the same number | An atomic counter increment allocates a number. A unique queue and number index provides a second check. |
| A customer joins twice | A partial unique queue and customer index covers waiting and called entries. A failed join rolls back the counter change. |
| Both staff members call someone | A partial unique queue index covers called entries. Concurrent callers cannot leave two tickets in service. |
| A call loses its audit trail | The service writes the transition and event in one transaction. Failure rolls both back. Each entry and action pair is unique. |
| A queue prefix changes | Each ticket retains the prefix issued at join time. Prefixes are unique within an organisation. |

Inspect the [entry indexes](../backend/src/models/QueueEntry.js), [queue indexes](../backend/src/models/Queue.js), [event indexes](../backend/src/models/QueueEvent.js) and [staff transaction](../backend/src/services/queue-operations.service.js). The [join tests](../backend/tests/entry.test.js) and [staff tests](../backend/tests/queue-operations.test.js) exercise these constraints against MongoDB.
