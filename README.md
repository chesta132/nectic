# nectic

A lightweight, type-safe Next.js utility library for building API routes and server actions — supports both **App Router** and **Pages Router**.

## Features

- Works with both **App Router** (`app/api/`) and **Pages Router** (`pages/api/`)
- Built-in **Zod validation** for body, params, and query
- **Handler chain** (middleware) support per route/method
- Flexible **CORS** configuration (static, dynamic, per-origin)
- Chainable **Reply builder** with consistent JSON envelope
- **Server Actions** support with middleware, validation, and recovery
- Unified error recovery via `recover`
- Type-safe request/response via `NectRequest` & `NectResponse`
- **Middleware proxy chain** via `NectProxy` for Next.js proxy (formerly middleware)

---

## Installation

```bash
pnpm add nectic zod
# or
npm install nectic zod
```

> **Peer dependencies:** `next >= 16.2.6`, `zod >= 4.4.3`

---

## Quick Start

### App Router

```ts
// app/api/user/route.ts
import { createAppRouter } from "nectic/route";
import { z } from "zod";

const router = createAppRouter();

export const GET = router.get((req, res, { reply }) => reply.success("hello").ok());

export const POST = router
  .validate({ body: z.object({ name: z.string() }) })
  .post((req, res, { reply, validated }) => reply.success(validated.body).created());
```

### Pages Router

```ts
// pages/api/user.ts
import { createPagesRouter } from "nectic/route";

const router = createPagesRouter();

router.get((req, res, { reply }) => reply.success("hello").ok());

export default router.page();
```

---

## Routing

### `createAppRouter(options?)` / `createPagesRouter(options?)`

Both return a router for a single route file.

| Option      | Type                                   | Description                                                 |
| ----------- | -------------------------------------- | ----------------------------------------------------------- |
| `cors`      | `CORSOpt`                              | See [CORS](#cors)                                           |
| `recover`   | `(error, req, res) => response`        | See [Error Recovery](#error-recovery)                       |
| `debugMode` | `boolean`                              | Adds `meta.debug` to errors. On in `development` and `test` |
| `statusMap` | `{ code: string[]; status: number }[]` | Maps error codes to HTTP statuses for `fail()`              |

### Router methods

| Method                                                          | Description                                                              |
| --------------------------------------------------------------- | ------------------------------------------------------------------------ |
| `.get()` `.post()` `.put()` `.patch()` `.delete()` `.options()` | Register `(...middlewares, handler)` for a method                        |
| `.all(...)`                                                     | Handles any method without its own route                                 |
| `.route(method, ...)`                                           | Registers a custom method, e.g. `"HEAD"`                                 |
| `.use(...middlewares)`                                          | Adds middlewares to routes registered **after** this call. Not chainable |
| `.validate(schemas)`                                            | Returns a builder whose routes are validated                             |
| `.page()`                                                       | Returns the Pages Router handler                                         |

Each method can only be registered once, otherwise a `NectError` is thrown. Unregistered methods get `405 METHOD_NOT_ALLOWED`.

---

## Handlers & Middleware

Handlers receive `(req, res, ctx)`. Middlewares also get `ctx.next`.

| Context      | Description                                           |
| ------------ | ----------------------------------------------------- |
| `reply`      | Reply builder                                         |
| `validated`  | Validated `body`, `param`, and `query`                |
| `appContext` | Next.js route context (App Router only)               |
| `next`       | Runs the next middleware or handler (middleware only) |

```ts
import { createAppRouter } from "nectic/route";

const router = createAppRouter();

router.use((req, res, { reply, next }) => {
  const token = req.getCookie("token");
  if (!token) return reply.error({ code: "UNAUTHORIZED", message: "Unauthorized" }).fail(401);
  req.set("token", token);
  return next();
});

export const GET = router.get((req, res, { reply }) => reply.success(req.get("token")).ok());
```

---

## Validation (Zod)

```ts
export const PATCH = router
  .validate({
    body: z.object({ name: z.string() }),
    param: z.object({ id: z.string() }),
    query: z.object({ page: z.coerce.number().optional() }),
  })
  .patch((req, res, { reply, validated }) => {
    const { name } = validated.body; // typed!
    return reply.success({ id: validated.param.id, name }).ok();
  });

// .validate() returns new instance that reference router
// so this won't work (doesn't validate in patch method)
//  router.validate(...);
//  export const PATCH = router.patch(...);
```

In the Pages Router, `param` is validated against `req.query`.

Validation failures return `400` with code `BAD_REQUEST`, message `Invalid payload`, and per-field messages in `data.fields`.

---

## Reply Builder

```ts
// Success
reply.success(data).ok(); // 200
reply.success(data).created(); // 201
reply.success(data).send(202); // custom status
reply.noContent(); // 204

// Error: status comes from fail(status), then statusMap, then 500
reply.error({ code: "NOT_FOUND", message: "User not found" }).fail(404);

// Metadata, cookies, headers
reply.info("Profile updated").success(user).ok();
reply.setCookies("token", value, { httpOnly: true }).success(user).ok();
reply.deleteCookies("token").success(null).ok();
reply.setHeader("X-Custom", "value").success(data).ok();

// Redirect & stream
reply.redirect("/login");
reply.stream(readableStream, { contentType: "text/event-stream" });
```

### Response Envelope

```jsonc
// Success
{ "data": { "id": 1 }, "meta": { "status": "SUCCESS" } }

// Error
{ "data": { "code": "NOT_FOUND", "message": "User not found" }, "meta": { "status": "ERROR" } }
```

---

## CORS

```ts
createAppRouter({ cors: true }); // reflects any origin
createAppRouter({ cors: "https://example.com" });
createAppRouter({ cors: ["https://a.com", "https://b.com"] });
createAppRouter({ cors: (origin) => !!origin?.endsWith(".example.com") }); // may be async
createAppRouter({ cors: { origin: "https://example.com", allowCredentials: true, allowHeaders: ["Content-Type"] } });
```

Don't combine `cors: true` with `allowCredentials`.

In the App Router you must export `OPTIONS` so preflight requests reach the router:

```ts
const router = createAppRouter({ cors: true });
router.use(logger);
export const GET = router.get((req, res, { reply }) => reply.success("pong").ok());
export const OPTIONS = GET; // automatic 204, skips middlewares
```

For a custom preflight handler, register `router.options(...)` before `router.use()`.

---

## Error Recovery

`recover` catches errors thrown while handling a route. `redirect()` and `notFound()` are passed through to Next.js.

```ts
import { createReply } from "nectic/server";

createAppRouter({
  recover: (error, req, res) => createReply({ req, res }).error({ code: "SERVER_ERROR", message: "Something went wrong" }).fail(500),
});
```

Without it, errors become `500 UNHANDLED_ERROR`.

---

## Server Actions

### Creating an Action

```ts
// actions/user.ts
"use server";

import { createNectAction } from "nectic/actions";
import { z } from "zod";

export const getUser = createNectAction().handle(({ outcome }, id: string) => {
  return outcome.success({ id }).ok();
});

export const createUser = createNectAction()
  .validate(z.tuple([z.object({ name: z.string() })]))
  .use(async ({ next, set }) => {
    set("role", "admin");
    return await next();
  })
  .handle(({ outcome, validated: [user], get }) => {
    return outcome.success({ ...user, role: get("role") as string }).ok();
  });
```

| Builder method           | Description                                      |
| ------------------------ | ------------------------------------------------ |
| `.option({ debugMode })` | Toggles `meta.debug` on errors                   |
| `.validate(z.tuple())`   | Validates the arguments, `.rest()` is supported  |
| `.use(middleware)`       | Adds a middleware, runs in registration order    |
| `.recover(fn)`           | Handles thrown errors with `(err, ctx, ...args)` |
| `.handle(handler)`       | Returns the callable action                      |

Every method except `.handle()` returns a new builder. `createNectAction({ debugMode, recover })` sets the same options up front.

Error field names are based on the argument position, e.g. `0.name`.

### Error Recovery

```ts
export const risky = createNectAction()
  .recover((err, { outcome }) => outcome.debug(err).error({ code: "DB_ERROR", message: "Database error" }).fail())
  .handle(async ({ outcome }) => outcome.success(await db.query()).ok());
```

Without it, thrown errors become `UNHANDLED_ERROR`. `redirect()` and `notFound()` are passed through to Next.js.

### Outcome Builder

```ts
outcome.success(data).ok();
outcome.error({ code: "NOT_FOUND", message: "User not found" }).fail();
outcome.info("Updated").success(data).respond();
outcome.success(users).paginate({ limit: 10, offset: 0 }).ok();
```

### Calling an Action

```ts
import { nectAction, isOutcomeError, isNectOutcomeError } from "nectic/actions";
import { getUser } from "@/actions/user";

// Safe mode: check the status yourself
const result = await nectAction(getUser)("user-123");
if (isOutcomeError(result)) console.error(result.data.message);
else console.log(result.data.id);

// Unsafe mode: throws NectOutcomeError on an error envelope
try {
  const { data } = await nectAction(getUser, { unsafe: true })("user-123");
} catch (err) {
  if (isNectOutcomeError(err)) console.error(err.data.code);
}
```

With `useActionState`, wrap the call because React passes the previous state first:

```ts
const [state, dispatch, isPending] = useActionState((_prev: unknown, id: string) => nectAction(getUser)(id), null);
```

---

## Proxy Middleware

`nectic` provides a composable middleware proxy chain for Next.js proxy (formerly middleware) via `nectic/proxy`.

### `createNectProxy()`

Creates a new `NectProxy` instance. Register handlers with `.use()` and export the result of `.handle()` as your Next.js proxy.

```ts
// proxy.ts
import { createNectProxy } from "nectic/proxy";

export default createNectProxy()
  .use(loggingProxy)
  .use([authProxy, extractIdProxy], { matcher: /^\/dashboard/ })
  .use(i18nProxy, { matcher: (req) => req.nextUrl.host === PUBLIC_HOST })
  .handle();
```

### `.use(proxy, option?)`

Registers one or more proxy handlers into the chain. An optional `matcher` scopes when they run.

```ts
// Single proxy, always runs
proxy.use(myHandler);

// Multiple proxies, scoped to a path
proxy.use([authProxy, roleProxy], { matcher: /^\/admin/ });

// Custom function matcher (async supported)
proxy.use(localeProxy, { matcher: (req) => req.getHeader("accept-language")?.startsWith("id") ?? false });
```

### Proxy Handler Signature

Each proxy handler receives `(req, event, ctx)`:

```ts
import { NextResponse } from "next/server";
import type { NectProxyFunc } from "nectic/proxy";

const authProxy: NectProxyFunc = async (req, event, ctx) => {
  const token = req.getCookie("token");
  if (!token) {
    return Response.redirect(new URL("/login", req.url));
  }

  // Call next proxy in chain
  if (ctx.isHasNext()) {
    return await ctx.next();
  } else {
    return NextResponse.next();
  }
};
```

| Parameter       | Type               | Description                                    |
| --------------- | ------------------ | ---------------------------------------------- |
| `req`           | `NectRequest`      | Unified request wrapper (same as route/server) |
| `event`         | `NextFetchEvent`   | Next.js fetch event                            |
| `ctx.next`      | `() => Promise<…>` | Calls the next matched proxy in chain          |
| `ctx.isHasNext` | `() => boolean`    | Returns `true` if there are more proxies ahead |

### Matcher Types

| Matcher Type | Example                                       | Behavior                             |
| ------------ | --------------------------------------------- | ------------------------------------ |
| `RegExp`     | `/^\/api/`                                    | Tests against `req.nextUrl.pathname` |
| `function`   | `(req, event) => boolean \| Promise<boolean>` | Custom sync or async match logic     |
| _(omitted)_  | —                                             | Matches all requests                 |

---

## `NectRequest` API

`NectRequest` is a unified request wrapper that works across both routers.

| Property / Method     | Description                                                |
| --------------------- | ---------------------------------------------------------- |
| `req.method`          | HTTP method (uppercased)                                   |
| `req.url`             | Full URL string                                            |
| `req.pathname`        | Pathname only (e.g. `/api/users`)                          |
| `req.query`           | Query params as `Record<string, string \| string[]>`       |
| `req.getQuery(key)`   | Get a single query param                                   |
| `req.headers`         | All headers as `Record<string, string>`                    |
| `req.getHeader(name)` | Get a single header value                                  |
| `req.cookies`         | All cookies as `Record<string, string>`                    |
| `req.getCookie(name)` | Get a single cookie                                        |
| `await req.body()`    | Parse request body (JSON, form, multipart, text)           |
| `req.ip`              | Best-effort client IP                                      |
| `req.isJson`          | Whether content-type is `application/json`                 |
| `req.isMultipart`     | Whether content-type is `multipart/form-data`              |
| `req.set(key, value)` | Store arbitrary data on the request (useful in middleware) |
| `req.get(key)`        | Retrieve stored data from the request                      |

---

## Package Exports

| Import path      | Contents                                                                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `nectic`         | `NectError`                                                                                                                                  |
| `nectic/route`   | `createAppRouter`, `createPagesRouter`, route types                                                                                          |
| `nectic/server`  | `NectRequest`, `NectResponse`, `Reply`, `nectRequest`, `nectResponse`, `createReply`                                                         |
| `nectic/actions` | `createNectAction`, `nectAction`, `createOutcome`, `Outcome`, `NectOutcomeError`, `isNectOutcomeError`, `isOutcomeError`, `isOutcomeSuccess` |
| `nectic/proxy`   | `NectProxy`, `createNectProxy`, `NectProxyFunc`, `Matcher`, `MatcherFunc`, `NectProxyContext`                                                |

---

## Development

```bash
# Install dependencies
pnpm install

# Build
pnpm build

# Build in watch mode
pnpm dev

# Unit tests
pnpm test

# Integration tests (builds a Next.js fixture)
pnpm test:integration
```

---

## License

ISC
