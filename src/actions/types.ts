import { Outcome } from "./outcome";
import { OutcomeSendResult } from "./outcome/types";
import { PromiseOrValue } from "../shared.type";
import { ZodTuple, ZodUnknown, input as ZodInput, output as ZodOutput } from "zod";

/**
 * Context object passed to every action handler and middleware.
 * Provides access to the `Outcome` builder, validated args, and a shared key-value store.
 */
export type ActionContext<Args extends ZodTuple = ZodTuple<[], ZodUnknown>, ReturnType = unknown> = {
  /** The `Outcome` builder used to shape and send the action response */
  outcome: Outcome<ReturnType>;
  /**
   * Array of validated arguments, produced by the Zod schemas declared in `.validate()`.
   * Matches positionally with the original action arguments.
   *
   * @example
   * ```ts
   * const action = createNectAction()
   *   .validate(z.tuple([z.object({ name: z.string() })]))
   *   .handle(({ outcome, validated }, raw) => {
   *     const [user] = validated; // user is { name: string }
   *     return outcome.success(user).ok();
   *   });
   * ```
   */
  validated: ZodOutput<Args>;
  /**
   * Retrieve a value from the shared context store.
   * Typically set by a middleware via `set()` and consumed by the next handler.
   *
   * @returns The stored value, or `undefined` if not set
   *
   * @example
   * ```ts
   * const user = ctx.get("user") as User;
   * ```
   */
  get: (name: string) => unknown;
  /**
   * Store a value in the shared context store.
   * Useful for passing data from middleware to subsequent handlers.
   *
   * @example
   * ```ts
   * ctx.set("user", fetchedUser);
   * ```
   */
  set: (name: string, value: unknown) => void;
};

/**
 * Context passed to middleware — extends `ActionContext` with a `next()` function
 * to advance to the next middleware or the final handler.
 */
export type ActionMiddlewareContext<Args extends ZodTuple = ZodTuple<[], ZodUnknown>, ReturnType = unknown> = ActionContext<
  Args,
  ReturnType
> & {
  /**
   * Calls the next middleware in the chain, or the final handler if no more middleware remain.
   * Must be awaited to ensure the chain executes correctly.
   *
   * @example
   * ```ts
   * const authMw: ActionMiddlewareFunc<z.ZodTuple<[z.ZodString]>> = async ({ next, set }, token) => {
   *   const user = await verifyToken(token);
   *   set("user", user);
   *   return await next();
   * };
   * ```
   */
  next: NextFunc;
};

/**
 * The `next()` function used inside middleware to advance the execution chain.
 * Can return synchronously or as a Promise.
 */
// never means this func doesn't bother original type
export type NextFunc = () => PromiseOrValue<OutcomeSendResult<never>>;

/**
 * Signature for an action middleware function.
 * Receives the extended middleware context (including `next`) followed by the raw action arguments.
 *
 * @example
 * ```ts
 * const logMw: ActionMiddlewareFunc<z.ZodTuple<[typeof userSchema]>> = async (
 *   { outcome, validated: [validatedUser], next, set },
 *   rawUser
 * ) => {
 *   set("user", validatedUser);
 *   return await next();
 * };
 * ```
 */
export type ActionMiddlewareFunc<Args extends ZodTuple = ZodTuple<[], ZodUnknown>, ReturnType = unknown> = (
  ctx: ActionMiddlewareContext<Args, ReturnType>,
  ...args: ZodInput<Args>
) => PromiseOrValue<OutcomeSendResult<ReturnType>>;

/**
 * Signature for the final action handler function.
 * Receives the base context (without `next`) and the raw action arguments.
 *
 * @example
 * ```ts
 * const handler: ActionFunc<z.ZodTuple<[typeof userSchema, z.ZodBoolean]>, { id: string }> = (
 *   { outcome, validated: [validUser] },
 *   rawUser,
 *   fromAuth
 * ) => {
 *   return outcome.success({ id: validUser.id }).ok();
 * };
 * ```
 */
export type ActionFunc<
  Args extends ZodTuple = ZodTuple<[], ZodUnknown>,
  ReturnType = unknown,
  RawArgs extends ZodInput<Args> = ZodInput<Args>,
> = (ctx: ActionContext<Args, ReturnType>, ...args: RawArgs) => PromiseOrValue<OutcomeSendResult<ReturnType>>;

/**
 * Configuration options for a `NectAction` instance.
 * Used with `.option()` to set debug mode. Validators are set with `.validate()`.
 *
 * @example
 * ```ts
 * createNectAction().option({
 *   debugMode: true,
 * });
 * ```
 */
export type ActionOption = {
  /**
   * When `true`, error responses will include a `debug` field in `meta`
   * containing the raw thrown value. Useful during development.
   */
  debugMode?: boolean;
};

/**
 * The callable function type returned by `.handle()`.
 * Represents the final dispatchable action — called like a regular async function.
 *
 * @example
 * ```ts
 * const getUser: NectActionFunc<[string], User> = createNectAction()
 *   .handle(({ outcome }, id) => outcome.success({ id }).ok());
 *
 * const result = await getUser("user-123");
 * ```
 */
export type NectActionFunc<Args extends any[] = any[], Result = unknown> = (...args: Args) => Promise<OutcomeSendResult<Result>>;

/**
 * Options for `nectAction()` — the client-side action caller.
 * Wraps a `NectActionFunc` and optionally enables `unsafe` mode.
 */
export type NectActionOption<Unsafe extends boolean = boolean> = {
  /**
   * When `true`, throws a `NectOutcomeError` if the action returns an error envelope.
   * When `false` or omitted, always returns the `OutcomeEnvelope` regardless of status.
   * @default false
   */
  unsafe?: Unsafe;
};

export type RecoverAction<Args extends ZodTuple = ZodTuple<[], ZodUnknown>> = (
  err: unknown,
  ctx: ActionContext<Args>,
  ...args: ZodInput<Args>
) => PromiseOrValue<OutcomeSendResult<any>>;

export type CreateNectActionOption = {
  recover?: RecoverAction;
  /** @default process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test" */
  debugMode?: boolean;
};

/** Success data of whatever a handler or middleware returns.. */
export type SuccessData<R> = 0 extends 1 & R ? never : R extends { meta: { status: "SUCCESS" }; data: infer D } ? D : never;
