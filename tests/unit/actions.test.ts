import { redirect, notFound } from "next/navigation";
import { describe, expect, expectTypeOf, test } from "vitest";
import { z, ZodTuple } from "zod";
import { ActionFunc, createNectAction, ErrorOutcomeType, isNectOutcomeError, nectAction } from "nectic/actions";

describe("actions", () => {
  test("invalid args return BAD_REQUEST", async () => {
    const action = createNectAction()
      .validate(z.tuple([z.string()]))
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
    const handler: ActionFunc<ZodTuple<[], null>> = ({ outcome }) => {
      outcome.debug("bug");
      throw new CustomError("error");
    };

    const action = createNectAction()
      .recover((err, { outcome }) =>
        err instanceof CustomError
          ? outcome.error({ code: "CUSTOM_ERROR", message: err.message }).fail()
          : outcome.error({ code: "INVALID", message: "" }).fail(),
      )
      // @ts-check should valid, no rest args
      .handle(handler);

    const result = await nectAction(action)();
    expect(result.data).toMatchObject({ code: "CUSTOM_ERROR", message: "error" });
    expect(result.meta.debug?.[0]).toBe("bug");
  });

  test("handler can type args without validate()", async () => {
    const action = createNectAction()
      .validate(z.tuple([z.string()]))
      .handle(({ outcome }, id, withoutValidate: number) => outcome.success([id, withoutValidate]).ok());
    expect((await nectAction(action)("a", 123)).data).toEqual(["a", 123]);
    expectTypeOf(action).parameters.toEqualTypeOf<[string, number]>();
  });

  test("rest tuple types and validates args", async () => {
    const action = createNectAction()
      .validate(z.tuple([z.string()]).rest(z.number()))
      .use(async ({ next }) => next())
      .handle(({ outcome, validated: [id, ...n] }) => outcome.success([id, ...n]).ok());
    expect((await nectAction(action)("a", 1, 2)).data).toEqual(["a", 1, 2]);
    // @ts-expect-error wrong arg type
    expect((await nectAction(action)(1)).meta.status).toBe("ERROR");
  });

  test("error fields are not relative to the argument", async () => {
    const action = createNectAction()
      .validate(z.tuple([z.object({ name: z.string() })]).rest(z.unknown()))
      // @ts-expect-error _a should be unknown
      .handle(({ outcome }, {}, _a: string) => outcome.success(1).ok());
    const res: any = await nectAction(action)({ name: 1 } as any);
    expect(Object.keys(res.data.fields)).toEqual(["0.name"]);
  });

  test("conditional return", async () => {
    const random = Math.random() * 100;
    const superLucky = random >= 70;
    const lucky = random >= 50;

    const action = createNectAction()
      .use(({ outcome, next }) => {
        if (superLucky) return outcome.success({ fromMiddleware: true, message: "super lucky", superLucky: true }).ok();
        return next();
      })
      .handle(({ outcome }) => {
        if (lucky) return outcome.success({ fromHandler: true, message: "lucky", lucky: true }).ok();
        else return outcome.success({ fromHandler: true, message: "unlucky", unlucky: true }).ok();
      });

    const res = await nectAction(action)();
    if (superLucky) expect(res.data).toMatchObject({ fromMiddleware: true, message: "super lucky", superLucky: true });
    else if (lucky) expect(res.data).toMatchObject({ fromHandler: true, message: "lucky", lucky: true });
    else expect(res.data).toMatchObject({ fromHandler: true, message: "unlucky", unlucky: true });

    expectTypeOf(res.data).toEqualTypeOf<
      | ErrorOutcomeType
      | {
          fromMiddleware: boolean;
          message: string;
          superLucky: boolean;
        }
      | {
          fromHandler: boolean;
          message: string;
          lucky: boolean;
        }
      | {
          fromHandler: boolean;
          message: string;
          unlucky: boolean;
        }
    >();
  });
});
