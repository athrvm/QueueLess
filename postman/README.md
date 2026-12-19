# QueueLess Postman tests

Import a collection through **Postman → Import → Files**. See its guide for setup, request bodies and expected responses. The default API prefix is `http://localhost:5000/api/v1`.

| Phase | Guide | Import |
|---|---|---|
| 1 | [Backend foundation](Phase-1.md) | [Collection](QueueLess-Phase-1.postman_collection.json) |
| 2 | [Authentication](Phase-2.md) | [Collection](QueueLess-Phase-2.postman_collection.json) |
| 3 | [Organisation management](Phase-3.md) | [Collection](QueueLess-Phase-3.postman_collection.json) |
| 4 | [Staff management](Phase-4.md) | [Collection](QueueLess-Phase-4.postman_collection.json) |
| 5 | [Queue management](Phase-5.md) | [Collection](QueueLess-Phase-5.postman_collection.json) |
| 6 | [Customer queue operations](Phase-6.md) | [Collection](QueueLess-Phase-6.postman_collection.json) |
| 7 | [Staff queue operations](Phase-7.md) | [Collection](QueueLess-Phase-7.postman_collection.json) |
| 8 | [Socket.IO integration](Phase-8.md) | [Collection](QueueLess-Phase-8.postman_collection.json) |

Use a disposable MongoDB replica set for collections that create organisations or change queue data. Run each collection in order with cookies enabled. The Phase 8 collection exercises HTTP triggers. Its guide also explains how to watch live Socket.IO events.
