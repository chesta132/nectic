import { NextRequest, NextResponse } from "next/server";
import { expect, test } from "vitest";
import { createNectProxy } from "../../src/proxy";

const run = (proxy: any, path: string) => proxy(new NextRequest(`http://localhost${path}`), {}) as Promise<Response>;

test("only matched proxies run", async () => {
  const proxy = createNectProxy()
    .use(() => NextResponse.json({ hit: true }), { matcher: /^\/admin/ })
    .handle();
  expect((await (await run(proxy, "/admin")).json()).hit).toBe(true);
  expect((await run(proxy, "/")).headers.get("x-middleware-next")).toBe("1");
});

test("next() moves to the following proxy", async () => {
  const proxy = createNectProxy()
    .use([(_r, _e, ctx) => ctx.next(), () => NextResponse.json({ second: true })])
    .handle();
  expect((await (await run(proxy, "/")).json()).second).toBe(true);
});
