# Phase 2 — Authentication in Postman

Import the [Phase 2 collection](QueueLess-Phase-2.postman_collection.json) and start the API against a [disposable MongoDB replica set](../documentation/README.md#register-an-organisation-and-its-administrator). The default base URL is `http://localhost:5000/api/v1`. Run all six folders together with the cookie jar enabled. The collection generates unique test emails and passwords, changes the current session and leaves one customer and one organisation with its admin in the test database. It signs out at the end.

Newman verified 16 requests and 38 assertions with zero failures.

The manual examples below are for a fresh test database. Reuse existing test accounts or change the emails and slug on subsequent runs. Send writes as **Body → raw → JSON** and keep the same hostname throughout.

## 2.1 Customer registration

**POST** [Register a customer](http://localhost:5000/api/v1/auth/register)

```json
{"name":"Sam Rai","email":"phase2-customer@example.org","password":"Phase two demo 2026!"}
```

Expect **201** and `data.user.role: "customer"`, with no session cookie. Save `data.user.id` as the customer ID. Repeating the request returns **409**. Adding `"role":"admin"` returns **400**.

## 2.2 Organisation administrator registration

**POST** [Register an organisation](http://localhost:5000/api/v1/organisations)

```json
{
  "admin":{"name":"Asha Rai","email":"phase2-owner@example.org","password":"Phase two demo 2026!"},
  "organisation":{"name":"Phase Two Clinic","slug":"phase-two-clinic"}
}
```

Expect **201** with both `data.user` and `data.organisation`. The owner role is `admin` and its organisation ID matches the newly created organisation. Save both IDs separately. A duplicate email or slug returns **409**. A standalone MongoDB instance returns **503** for organisation registration.

## 2.3 Login

**POST** [Log in as the customer](http://localhost:5000/api/v1/auth/login)

```json
{"email":"phase2-customer@example.org","password":"Phase two demo 2026!"}
```

Expect **200** and a `Set-Cookie` header for `queueless_session`. Check that the cookie is HttpOnly, SameSite=Lax and scoped to `/api/v1`. Production also sets Secure. A wrong password returns **401**. Keep test cookies private.

## 2.4 Authentication middleware

**GET** [Current user](http://localhost:5000/api/v1/auth/me) with an active login. Expect **200** and `Cache-Control: no-store`. Adding `?id={{ownerId}}` returns the same customer because the cookie identifies the session. An absent or expired session returns **401**. The middleware runs on protected routes such as this one.

## 2.5 Logout

**POST** [Log out](http://localhost:5000/api/v1/auth/logout)

```json
{}
```

Expect **200** and an expired session cookie. Repeat **GET** [Current user](http://localhost:5000/api/v1/auth/me) and expect **401**. As a negative test, send logout with `Origin: https://untrusted.example` while signed in. Expect **403** and confirm the same session still works.

## 2.6 Current user

Sign in again through the login endpoint as `phase2-owner@example.org`, then send **GET** [Current user](http://localhost:5000/api/v1/auth/me). Expect **200** with the admin’s ID, name, email, role and organisation ID. The response does not issue a replacement cookie. Sign out afterwards.
