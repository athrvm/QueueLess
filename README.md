# QueueLess

QueueLess lets customers join a virtual queue and follow their ticket in real time. Organisation admins manage queues and staff, and assigned staff call, complete or skip tickets.

[Run QueueLess locally](documentation/README.md#run-locally) · [Run the tests](documentation/README.md#verify) · [Explore the Postman collections](postman/README.md)

## Run the application

QueueLess uses React, Vite and Tailwind CSS with an Express API, MongoDB and Socket.IO. Follow the [backend setup](documentation/README.md#run-locally) with a replica set, then [start the frontend](documentation/README.md#phase-9-react-frontend) in another terminal.

![QueueLess sign-in screen](documentation/screenshots/login.png)

[Mobile ticket](documentation/screenshots/ticket.png) · [Staff counter](documentation/screenshots/staff.png) · [Try the full workflow](documentation/README.md#walk-through-a-queue)

## Project documentation

- [Setup, API reference and live updates](documentation/README.md)
- [Technical report (Word)](documentation/QueueLess-Technical-Report.docx)
- [Development log](documentation/DEVELOPMENT.md)
- [Contribution guide](documentation/CONTRIBUTING.md)

## Code0 experience

I used Code0 to trace session handling, review the Socket.IO testing instructions and check how simultaneous staff requests claim a ticket. The [activity record](documentation/CODE0.md) explains what I verified and what changed after each review.
