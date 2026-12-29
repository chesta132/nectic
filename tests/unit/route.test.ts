import { redirect } from "next/navigation";
import { NextRequest } from "next/server";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import { createAppRouter } from "../../src/route";

const call = (handler: any, method = "GET", init: { body?: string; headers?: Record<string, string>; query?: string } = {}) =>
  handler(
    new NextRequest(`http://localhost/api${init.query ?? ""}`, {
      method,
      body: init.body,
      headers: { "content-type": "application/json", ...init.headers },
    }),
    { params: Promise.resolve({}) },
  ) as Promise<Response>;

describe("app router", () => {
  test("validates body", async () => {
    const POST = createAppRouter()
      .validate({ body: z.object({ id: z.number() }) })
      .post((_req, _res, { reply, validated }) => reply.success(validated.body).ok());

    expect((await call(POST, "POST", { body: '{"id":"a"}' })).status).toBe(400);
    const ok = await call(POST, "POST", { body: '{"id":1}' });
    expect(ok.status).toBe(200);
    expect((await ok.json()).data).toEqual({ id: 1 });
  });

  test("validates query", async () => {
    const GET = createAppRouter()
      .validate({ query: z.object({ page: z.coerce.number() }) })
      .get((_req, _res, { reply, validated }) => reply.success(validated.query).ok());
    expect((await (await call(GET, "GET", { query: "?page=2" })).json()).data).toEqual({ page: 2 });
  });

  test("runs middleware before the handler", async () => {
    const GET = createAppRouter().get(
      (req, _res, { next }) => (req.set("user", "ches"), next()),
      (req, _res, { reply }) => reply.success(req.get("user")).ok(),
    );
    expect((await (await call(GET)).json()).data).toBe("ches");
  });

  test("unknown method returns 405", async () => {
    const GET = createAppRouter().get((_req, _res, { reply }) => reply.success("ok").ok());
    expect((await call(GET, "DELETE")).status).toBe(405);
  });

  test("OPTIONS answers CORS preflight", async () => {
    const GET = createAppRouter({ cors: ["http://a.com"] }).get((_req, _res, { reply }) => reply.success("ok").ok());
    const res = await call(GET, "OPTIONS", { headers: { origin: "http://a.com" } });
    expect(res.status).toBe(204);
    expect(res.headers.get("access-control-allow-origin")).toBe("http://a.com");
  });

  test("setRecover handles thrown errors", async () => {
    const GET = createAppRouter()
      .setRecover(() => new Response("saved", { status: 418 }))
      .get(() => {
        throw new Error("boom");
      });
    expect((await call(GET)).status).toBe(418);
  });

  test("redirect() is rethrown to Next", async () => {
    const GET = createAppRouter().get(() => redirect("/login"));
    await expect(call(GET)).rejects.toHaveProperty("digest");
  });
});
