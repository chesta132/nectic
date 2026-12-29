import { NectOutcomeError } from "./error";
import { ErrorOutcomeType, OutcomeEnvelope } from "./outcome/types";
import { NectActionFunc, NectActionOption } from "./types";

/**
 * Wraps a `NectActionFunc` into a reusable callable function with built-in outcome handling.
 *
 * Returns a new function with the same argument signature as the original action,
 *
 * **Unsafe mode** (`unsafe: true`):
 * The wrapped function throws a `NectOutcomeError` if the action returns an error envelope.
 *
 * @template Args - Tuple of argument types passed to the action
 * @template Result - The success data type returned by the action
 * @template Unsafe - Determines whether errors throw or are returned in the envelope
 *
 * @returns
 *   - If `unsafe: true` → `(...args: Args) => OutcomeEnvelope<Result, true>` (error path throws instead)
 *   - If `unsafe: false` or omitted → `(...args: Args) => OutcomeEnvelope<Result | ErrorOutcomeType, boolean>`
 *
 * @throws {NectOutcomeError} When `unsafe: true` and the action returns an error envelope
 *
 * @example
 * ```ts
 * // Safe mode — wrap once, call many times
 * const getUser = nectAction(getUserAction);
 * const result = await getUser("user-123");
 * if (isOutcomeError(result)) {
 *   console.error(result.data.message);
 * }
 *
 * // Unsafe mode — throws on error
 * const getUser = nectAction(getUserAction, { unsafe: true });
 * try {
 *   const result = await getUser("user-123");
 *   console.log(result.data);
 * } catch (err) {
 *   if (err instanceof NectOutcomeError) {
 *     console.error(err.data.code);
 *   }
 * }
 * ```
 */
export function nectAction<Args extends any[] = unknown[], Result = unknown, Unsafe extends boolean = boolean>(
  action: NectActionFunc<Args, Result>,
  options?: NectActionOption<Unsafe>,
): (...args: Args) => ActionReturn<Result, Unsafe> {
  const { unsafe } = options ?? {};

  return (...args: Args) => {
    try {
      return action(...args).then((result) => {
        if (result.meta.status === "ERROR" && unsafe) {
          throw new NectOutcomeError(result as OutcomeEnvelope<ErrorOutcomeType, false>);
        }
        return result;
      }) as ActionReturn<Result, Unsafe>;
    } catch (err) {
      if (unsafe) throw err;
      return Promise.resolve({
        meta: { status: "ERROR" },
        data: { code: "UNHANDLED_ERROR", message: "Unhandled error", information: { err } },
      }) as ActionReturn<Result, Unsafe>;
    }
  };
}

// helper types
type ActionReturn<Result, Unsafe extends boolean> = Promise<
  [Unsafe] extends [true] ? OutcomeEnvelope<Exclude<Result, ErrorOutcomeType>, true> : OutcomeEnvelope<Result | ErrorOutcomeType, boolean>
>;

/** Check is `result` error in envelope */
export const isOutcomeError = <T>(result: OutcomeEnvelope<T>): result is OutcomeEnvelope<ErrorOutcomeType, false> =>
  result.meta.status === "ERROR";
/** Check is `result` success in envelope */
export const isOutcomeSuccess = <T>(result: OutcomeEnvelope<T>): result is OutcomeEnvelope<Exclude<T, ErrorOutcomeType>, true> =>
  result.meta.status === "SUCCESS";
/** Check is `err` is NectOutcomeError instance */
export const isNectOutcomeError = (err: any): err is NectOutcomeError => err instanceof NectOutcomeError;
