# Follow ticket GP004

[Documentation](README.md) / Three-minute local demonstration

The screenshots show fictional data from one local run. To repeat it, [configure the app](SETUP.md), then [seed an empty, disposable database](SETUP.md#reset-and-load-realistic-demo-data). That optional command replaces the selected database. Use the generated password privately and restart the API. Open each account in a separate browser profile.

| Profile | Email | Start here |
| --- | --- | --- |
| Administrator | `admin1@example.test` | Queues → General Practice → Manage |
| Assigned staff | `staff01@example.test` | Assigned queues → General Practice → Open queue |
| Customer | `customer08@example.test` | My tickets → GP004 → View ticket |
| Public visitor | No account | Open the Live board link in a separate window |

## 0:00–0:40 · Set up the counter

“Riverside Family Clinic offers five services. Its administrator assigns staff to General Practice. There are four waiting tickets and one person being served.”

[Sign in](screenshots/login.png) · [Admin queues](screenshots/admin.png) · [Staff directory](screenshots/team.png)

![Queue settings, status totals and assigned staff](screenshots/management.png)

## 0:40–1:20 · Find the customer’s ticket

“Customers can search across organisations. This customer already holds GP004, so I’ll open it from My tickets. Position 1 means next in line. GP003 is still at the counter.”

[Find an organisation](screenshots/discovery.png) · [Choose a queue](screenshots/selection.png) · [Ticket history](screenshots/customer.png)

## 1:20–2:20 · Call the next person

Show the [staff counter](screenshots/counter.png) beside the customer’s phone view. On the staff screen select **Complete** for GP003, then **Call next** once. Leave the customer view untouched.

<table><tr><th>Before the call</th><th>After the call</th></tr><tr><td><img src="screenshots/waiting.png" width="275" alt="GP004 next in line"></td><td><img src="screenshots/called.png" width="275" alt="GP004 called"></td></tr></table>

“The customer’s screen updates automatically. The public display shows the token and recent calls without a customer name.” Allow up to five seconds for [the original board](screenshots/board.png) to refresh.

![GP004 now serving with three waiting](screenshots/board-called.png)

## 2:20–3:00 · Explain the result

“Two staff members can press Call next at the same time. A unique index allows one called ticket per queue. The transaction also records who called it. If that record fails, the ticket stays waiting.”

Show the [concurrent-call and rollback tests](../backend/tests/queue-operations.test.js), [QA results](Phase-10-QA.md) and [Code0 review](CODE0.md). To demonstrate a new join instead, use the [empty-database walkthrough](SETUP.md#walk-through-a-queue).
