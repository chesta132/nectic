import { unstable_rethrow } from "next/navigation";
import { omit } from "../shared";
import { zodErrorToReplyError } from "../validator/formatZod";
import { Outcome } from "./outcome";
import { OutcomeSendResult } from "./outcome/types";
import {
  ActionContext,
  ActionFunc,
  ActionMiddlewareFunc,
  ActionOption,
  CreateNectActionOption,
  NectActionFunc,
  RecoverAction,
  ActionMiddlewareContext,
  SuccessData,
} from "./types";
import { Accepts, ExcludeRest, ExtractRestType, HasRest, IsUnknown, PromiseOrValue } from "../shared.type";
import { unknown, input as ZodInput, output as ZodOutput, ZodTuple, ZodUnknown } from "zod";

/**
 * The core server-side action builder.
 *
 * `NectAction` follows a fluent, immutable builder pattern — every method returns
 * a cloned instance so you can safely branch and reuse configurations.
 *
 * **Typical usage:**
 * 1. Create a base action with `createNectAction()`
 * 2. Optionally configure via `.option()` (debug mode)
 * 3. Optionally validate arguments via `.validate()` and set a fallback via `.recover()`
 * 4. Optionally attach middleware via `.use()` (runs before the handler)
 * 5. Finalize with `.handle()` — returns the dispatchable action function
 *
 * @example
 * ```ts
 * // Basic action — no validation, no middleware
 * export const getUser = createNectAction()
 *   .handle(({ outcome }, id: string) => {
 *     return outcome.success({ id }).ok();
 *   });
 *
 * // With Zod validation and middleware
 * export const createUser = createNectAction()
 *   .option({ debugMode: process.env.NODE_ENV === "development" })
 *   .validate(z.tuple([z.object({ name: z.string() })]))
 *   .use(async ({ next, set, validated: [user] }) => {
 *     set("role", "admin");
 *     return await next();
 *   })
 *   .handle(({ outcome, validated: [user], get }) => {
 *     const role = get("role");
 *     return outcome.success({ ...user, role }).ok();
 *   });
 * ```
 */
export class NectAction<Args extends ZodTuple = ZodTuple<[], null>, ReturnType = unknown> {
  private middlewares: ActionMiddlewareFunc<Args, ReturnType>[] = [];
  private handler?: ActionFunc<Args, ReturnType>;
  private opt: ActionOption = { debugMode: process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test" };
  private validator?: ZodTuple;
  private _recover?: RecoverAction<Args>;

  constructor(middlewares?: typeof this.middlewares, handler?: typeof this.handler) {
    this.middlewares = middlewares ?? [];
    this.handler = handler;
  }

  private createContext(args: ZodInput<Args>) {
    const outcome = new Outcome<ReturnType>({ debugMode: this.opt.debugMode });
    let validated = [] as ZodOutput<Args>;
    if (this.validator) {
      const validatorLen = this.validator.def.items.length;
      const hasRest = !!this.validator.def.rest;
      let argsToValidate = args;
      if (!hasRest && validatorLen < args.length) {
        argsToValidate = args.slice(0, validatorLen) as ZodInput<Args>;
      }

      const result = this.validator.safeParse(argsToValidate);
      if (!result.success) {
        return { outcome, error: zodErrorToReplyError(result.error) };
      }
      validated = result.data as ZodOutput<Args>;
    }
    const safe: Record<string, unknown> = {};
    const ctx: ActionContext<Args, ReturnType> = {
      outcome,
      validated,
      get: (name) => safe[name],
      set: (name, value) => (safe[name] = value),
    };

    let i = 0;
    let handlerExecuted = false;
    const next = async () => {
      const middleware = this.middlewares[i++] as ActionMiddlewareFunc<Args, ReturnType> | undefined;
      if (middleware) {
        return await middleware({ ...ctx, next }, ...(args as any));
      }
      if (this.handler && !handlerExecuted) {
        handlerExecuted = true;
        return await (this.handler as Function)(ctx, ...args);
      }
      return ctx.outcome.error({ code: "UNHANDLED_ERROR", message: "No handler" }).fail();
    };
    return { ...ctx, next };
  }

  private dispatch = (async (...args: ZodInput<Args>) => {
    const ctx = this.createContext(args);
    if (ctx.error) {
      return ctx.outcome
        .error(omit(ctx.error, ["debug"]))
        .debug(ctx.error.debug)
        .fail();
    }
    try {
      return await ctx.next();
    } catch (err) {
      unstable_rethrow(err); // let redirect()/notFound() reach Next
      if (this._recover) return await this._recover(err, ctx, ...args);
      return ctx.outcome.error({ code: "UNHANDLED_ERROR", message: "Unhandled error" }).debug(err).fail();
    }
  }) as NectActionFunc<ZodInput<Args>, ReturnType>;

  /**
   * Returns a shallow clone of this `NectAction` instance.
   * Used internally to ensure immutability across the builder chain.
   *
   * @returns A new `NectAction` with the same middlewares, handler, and options
   */
  clone() {
    const cloned = new NectAction([...this.middlewares], this.handler);
    cloned.opt = { ...this.opt };
    cloned.validator = this.validator;
    cloned._recover = this._recover;
    return cloned;
  }

  /**
   * Configure options for this action — debug mode.
   * Merges with any existing options and returns a new cloned instance.
   *
   * @default opt.debugMode = process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test"
   * @returns A new `NectAction`
   *
   * @example
   * ```ts
   * const action = createNectAction()
   *   .option({
   *     debugMode: true,
   *   });
   * ```
   */
  option(opt: ActionOption) {
    const cloned = this.clone();
    cloned.opt = { ...cloned.opt, ...opt };
    return cloned;
  }

  /**
   * Set a fallback for errors thrown by middlewares or the handler.
   * Next.js errors (`redirect()`, `notFound()`) are rethrown and never reach it.
   *
   * @returns A new `NectAction`
   *
   * @example
   * ```ts
   * const action = createNectAction()
   *   .recover(globalRecover);
   * ```
   */
  recover(recover: RecoverAction<Args>) {
    const cloned = this.clone();
    cloned._recover = recover;
    return cloned;
  }

  /**
   * Configure arguments validator for this action.
   *
   * @returns A new `NectAction`
   *
   * @example
   * ```ts
   * const action = createNectAction()
   *   .validate(z.tuple([user]).rest(z.unknown()))
   *   .handle(({ outcome, validated: [user] }, userArg) => {
   *     // userArg is not validated and clear from caller
   *     return outcome.success(user).ok(); // user is { name: string }
   *   });
   * ```
   */
  validate<V extends ZodTuple>(validator: V) {
    const cloned = this.clone() as unknown as NectAction<V, ReturnType>;
    cloned.validator = validator;
    return cloned;
  }

  /**
   * Attach a middleware to the action chain.
   * Middleware runs before the final handler and receives `ctx.next()` to continue the chain.
   *
   * Multiple `.use()` calls stack in order — the first registered runs first.
   * Returns a new cloned instance with the middleware appended.
   *
   * @template FullR Do not input this generic
   * @returns A new `NectAction` instance with the middleware added
   *
   * @example
   * ```ts
   * const action = createNectAction()
   *   .use(async ({ next, set, validated: [user] }) => {
   *     set("role", await fetchRole(user.id));
   *     return await next();
   *   })
   *   .handle(({ outcome, get }) => {
   *     const role = get("role") as string;
   *     return outcome.success({ role }).ok();
   *   });
   * ```
   */
  use<
    R,
    // type helper so it can automatically set R in inline code
    FullR extends PromiseOrValue<OutcomeSendResult<R>> = PromiseOrValue<OutcomeSendResult<R>>,
  >(middleware: (ctx: ActionMiddlewareContext<Args, R>, ...args: ZodInput<Args>) => FullR) {
    type New = SuccessData<Awaited<FullR>>;
    // prevent assert to unknown
    type Result = IsUnknown<ReturnType> extends true ? New : ReturnType | New;

    const cloned = this.clone();
    cloned.middlewares.push(middleware as any);
    return cloned as unknown as NectAction<Args, Result>;
  }

  /**
   * Finalize the action with a handler function and return the dispatchable action.
   *
   * Calling `.handle()` locks the builder — it returns a plain async function
   * (not a `NectAction`) that can be passed to `nectAction()`.
   *
   * The handler receives `ActionContext` (without `next`) and the raw action arguments.
   * It must return a result from `outcome.ok()`, `outcome.fail()`, or `outcome.respond()`.
   *
   * @template FullR Do not input this generic
   * @template RawArgs You have to put `.rest(z.unknown())` in validate if you want to set rest type is unknwon
   * because `RawArgs` unknown rest is filtered
   * @returns A bound async function `(...args) => Promise<OutcomeSendResult<NewReturnType>>`
   *
   * @example
   * ```ts
   * export const getUser = createNectAction()
   *   .validate(z.tuple([z.string()]))
   *   .handle(({ outcome, validated: [id] }, rawId) => {
   *     if (!id) return outcome.error({ code: "NOT_FOUND", message: "User not found" }).fail();
   *     return outcome.success({ id }).ok();
   *   });
   * ```
   */
  handle<
    R,
    // [...ZodInput<Args>, ...unknown[]] so handler can add args without validating
    RawArgs extends HasRest<ZodInput<Args>> extends true ? ZodInput<Args> : [...ZodInput<Args>, ...unknown[]] = HasRest<
      ZodInput<Args>
    > extends true
      ? ZodInput<Args>
      : [...ZodInput<Args>, ...unknown[]],
    // type helper so it can automatically set R in inline code
    FullR extends PromiseOrValue<OutcomeSendResult<R>> = PromiseOrValue<OutcomeSendResult<R>>,
  >(
    handler: ((ctx: ActionContext<Args, R>, ...args: RawArgs) => FullR) &
      (unknown[] extends ZodInput<Args> ? unknown : Accepts<RawArgs, ZodInput<Args>> extends true ? unknown : never),
  ) {
    type New = SuccessData<Awaited<FullR>>;
    // prevent assert to unknown
    type Result = IsUnknown<ReturnType> extends true ? New : ReturnType | New;
    // no schema: the handler's annotations type the args, otherwise the schema does
    type CallArgs =
      HasRest<ZodInput<Args>> extends true
        ? ZodInput<Args>
        : IsUnknown<ExtractRestType<RawArgs>> extends false
          ? RawArgs
          : ExcludeRest<RawArgs> extends ZodInput<Args>
            ? ZodInput<Args>
            : ExcludeRest<RawArgs>;

    const cloned = this.clone() as unknown as NectAction<Args, Result>;
    cloned.handler = handler as any;
    return cloned.dispatch.bind(cloned) as unknown as NectActionFunc<Extract<CallArgs, any[]>, Result>;
  }
}

/**
 * Creates a fresh `NectAction` builder instance.
 *
 * This is the entry point for defining server actions in Nect.
 * Chain `.option()`, `.validate()`, `.recover()`, `.use()`, and `.handle()` to build the action.
 *
 * @param options.debugMode - Overrides the default debug mode
 * @param options.recover - Fallback for thrown errors, same as `.recover()`
 * @returns A new `NectAction` instance with no validator, middlewares, or handler
 *
 * @example
 * ```ts
 * // Minimal action
 * export const ping = createNectAction()
 *   .handle(({ outcome }) => outcome.success({ pong: true }).ok());
 *
 * // With validation
 * export const createPost = createNectAction()
 *   .validate(z.tuple([z.object({ title: z.string() })]))
 *   .handle(({ outcome, validated: [post] }) => {
 *     return outcome.success({ id: "new-id", ...post }).ok();
 *   });
 * ```
 */
export const createNectAction = ({ debugMode, recover }: CreateNectActionOption = {}) => {
  let action = new NectAction();
  if (debugMode !== undefined) action = action.option({ debugMode });
  if (recover) action = action.recover(recover);
  return action;
};
