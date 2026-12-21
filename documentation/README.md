# QueueLess documentation

[Project overview](../README.md) · [Technical report (PDF)](reports/QueueLess-Technical-Report.pdf) · [Development record (PDF)](reports/Development-Record-Phases-1-10.pdf)

## Run locally

Start with [installation and configuration](SETUP.md). To see an example before installing, [follow GP004 through service](DEMO.md).

## Register an organisation and its administrator

Use a [transaction-capable replica set](SETUP.md#1-prepare-mongodb). Then follow the [registration request and expected response](API.md#register-an-organisation-and-its-administrator).

## Understand the implementation

| Question | Guide |
| --- | --- |
| How do the client, API and Socket.IO work together? | [Architecture and request sequence](ARCHITECTURE.md) |
| How does the database prevent duplicate calls? | [Collections, indexes and ticket states](DATABASE.md) |
| What requests and events are available? | [API reference](API.md) and [Postman collections](../postman/README.md) |
| How did Code0 contribute? | [Three reviews and the checks behind them](CODE0.md) |
| How did the project evolve? | [Development log](DEVELOPMENT.md) and [Git workflow](CONTRIBUTING.md) |

## Verify

[Run the test suites](TESTING.md) or [inspect the dated QA results](Phase-10-QA.md). Browser automation uses disposable accounts and databases. The manual walkthrough works without Playwright.

## Phase 9 React frontend

The [frontend setup](SETUP.md#3-start-react) and [customer, staff and admin walkthrough](SETUP.md#walk-through-a-queue) are in the setup guide.

## Historical reference

The [original 24-page development report](reports/Development-Record-Phases-1-10.pdf) preserves the phase-by-phase implementation notes. Use the current guides above for setup and testing.
