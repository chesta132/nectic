import { redirect, notFound } from "next/navigation";
import { describe, expect, test } from "vitest";
import { z } from "zod";
import { createNectAction, isNectOutcomeError, nectAction } from "../../src/actions";

describe("actions", () => {
  test("invalid args return BAD_REQUEST", async () => {
    const action = createNectAction()
      .validate([z.string()])
      .handle(({ outcome }) => outcome.success("ok").ok());
    const res: any = await nectAction(action)(123 as any);
    expect(res.meta.status).toBe("ERROR");
    expect(res.data.code).toBe("BAD_REQUEST");
  });

  test("middlewares run in order and share values", async () => {
    const action = createNectAction()
      .use(async ({ set, next }) => (set("trail", ["a"]), next()))
      .use(async ({ get, set, next }) => (set("trail", [...(get("trail") as string[]), "b"]), next()))
      .handle(({ outcome, get }) => outcome.success(get("trail")).ok());
    expect((await nectAction(action)()).data).toEqual(["a", "b"]);
  });

  test("use() does not mutate the base builder", async () => {
    const base = createNectAction();
    let ran = false;
    base.use(async ({ next }) => ((ran = true), next()));
    await nectAction(base.handle(({ outcome }) => outcome.success(1).ok()))();
    expect(ran).toBe(false);
  });

  test("unsafe mode throws NectOutcomeError", async () => {
    const action = createNectAction().handle(({ outcome }) => outcome.error({ code: "NOT_FOUND", message: "nope" }).fail());
    await expect(nectAction(action, { unsafe: true })()).rejects.toSatisfy(isNectOutcomeError);
  });

  test("thrown errors become UNHANDLED_ERROR", async () => {
    const action = createNectAction().handle(() => {
      throw new Error("boom");
    });
    expect(((await nectAction(action)()).data as any).code).toBe("UNHANDLED_ERROR");
  });

  test.each([
    ["redirect", () => redirect("/login")],
    ["notFound", () => notFound()],
  ])("%s() is rethrown to Next", async (_name, call) => {
    const action = createNectAction().handle(() => call());
    await expect(nectAction(action)()).rejects.toHaveProperty("digest");
  });

  test("recover action", async () => {
    class CustomError extends Error {}
    const action = createNectAction()
      .recover((err, { outcome }) =>
        err instanceof CustomError
          ? outcome.error({ code: "CUSTOM_ERROR", message: err.message }).fail()
          : outcome.error({ code: "INVALID", message: "" }).fail(),
      )
      .handle(({ outcome }) => {
        outcome.debug("bug");
        throw new CustomError("error");
      });

    const result = await nectAction(action)();
    expect(result.data).toMatchObject({ code: "CUSTOM_ERROR", message: "error" });
    expect(result.meta.debug?.[0]).toBe("bug");
  });
});
