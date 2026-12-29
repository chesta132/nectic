import { execSync, spawn, type ChildProcess } from "node:child_process";
import { afterAll, beforeAll, expect, test } from "vitest";

const port = 3123;
const url = (path: string) => `http://localhost:${port}${path}`;
const post = (path: string, body: unknown) =>
  fetch(url(path), { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
let server: ChildProcess;

beforeAll(async () => {
  execSync("pnpm build && pnpm next build tests/fixture", { stdio: "inherit" });
  server = spawn("node_modules/.bin/next", ["start", "tests/fixture", "-p", String(port)], { stdio: "inherit" });
  for (let i = 0; i < 100; i++) {
    try {
      await fetch(url("/"));
      return;
    } catch {
      await new Promise((r) => setTimeout(r, 200));
    }
  }
  throw new Error("Next server did not start");
}, 180_000);

afterAll(() => void server?.kill());

test('"use server" action works in a server component', async () => {
  expect(await (await fetch(url("/"))).text()).toContain("hello from action");
});

test("redirect() inside an action redirects", async () => {
  const res = await fetch(url("/go"), { redirect: "manual" });
  expect(res.status).toBe(307);
});

test("app router validates and replies", async () => {
  expect((await post("/api/users", { name: 1 })).status).toBe(400);
  expect((await (await post("/api/users", { name: "ches" })).json()).data).toEqual({ name: "ches" });
});

test("pages router reads the body", async () => {
  expect((await (await post("/api/echo", { a: 1 })).json()).data).toEqual({ a: 1 });
});

test("proxy matcher runs in Next", async () => {
  expect((await fetch(url("/blocked"))).status).toBe(403);
});
