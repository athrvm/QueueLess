# Phase 1 — Backend foundation in Postman

Import the [Phase 1 collection](QueueLess-Phase-1.postman_collection.json). Start the API with a reachable MongoDB instance using the [local setup](../documentation/README.md#run-locally). A standalone MongoDB instance is sufficient for Phase 1. The collection sends requests without signing in or creating records.

The collection defaults to `http://localhost:5000/api/v1`. Match `clientOrigin` to the server’s `CLIENT_ORIGIN`. Its default is `http://localhost:5173`. Run both folders while the database is healthy.
Newman verified five requests and 14 assertions with zero failures.

## Readiness and HTTP headers

**GET** [Health](http://localhost:5000/api/v1/health) without a request body. Expect **200** and:

```json
{"success":true,"message":"Service ready","data":{"database":"connected"}}
```

- Check `Cache-Control: no-store` and `X-Content-Type-Options: nosniff`.
- Send `Origin: http://localhost:5173` or your configured origin. Expect it in `Access-Control-Allow-Origin` and expect `Access-Control-Allow-Credentials: true`.
- Repeat with `Origin: https://untrusted.example`. The readiness route still returns **200**, with no allow-origin header. Browsers use that header to decide whether to expose the response across origins.

## HTTP error handling

| Request | Content | Expected |
|---|---|---|
| **GET** [Missing route](http://localhost:5000/api/v1/missing-phase-one-test) | No body | **404**, `Route not found` |
| **POST** [Malformed JSON](http://localhost:5000/api/v1/health) | Body → raw → JSON with a single `{` | **400**, `Bad request` |
| **POST** [Oversized JSON](http://localhost:5000/api/v1/health) | Run the collection request, which generates a body over 100 KB locally | **413**, `Request body too large` |

## Optional database outage check

While the API is running, stop only the disposable MongoDB test instance. Send **GET** [Health](http://localhost:5000/api/v1/health) again. Expect **503** and:

```json
{"success":false,"message":"Service unavailable","data":{"database":"unavailable"}}
```

Restart the database and confirm **200** once the API reconnects. Initial startup also requires a database connection. Keep the database running throughout the collection run, then perform this outage check separately.
