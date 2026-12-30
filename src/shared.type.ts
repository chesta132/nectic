/** Promise of `T` with union of `T` */
export type PromiseOrValue<T> = T | Promise<T>;

export type IsUnknown<T> = unknown extends T ? (keyof T extends never ? (T extends never ? false : true) : false) : false;

/** For tuple */
export type HasRest<T extends readonly unknown[]> = number extends T["length"] ? true : false;

/** Fixed params of a tuple: [A, B, ...C[]] -> [A, B] */
export type ExcludeRest<T extends readonly unknown[]> = T extends readonly [infer First, ...infer Rest]
  ? [First, ...ExcludeRest<Rest>]
  : [];

/** Rest element of a tuple: [A, B, ...C[]] -> C, never if there is no rest */
export type ExtractRestType<T extends readonly unknown[]> = T extends readonly [unknown, ...infer Rest]
  ? ExtractRestType<Rest>
  : number extends T["length"]
    ? T[number]
    : never;

/**
 * Checks that every handler param can accept what the schema lets through
 * at the same position. Resolves to `false` if a param is narrower than its input.
 */
export type Accepts<Params, Input> = Params extends [infer P, ...infer Ps]
  ? Input extends []
    ? true
    : Input extends [infer I, ...infer Is]
      ? [I] extends [P]
        ? Accepts<Ps, Is>
        : false
      : Input extends (infer I)[]
        ? [I] extends [P]
          ? Accepts<Ps, Input>
          : false
        : true
  : Params extends []
    ? true
    : Params extends (infer P)[]
      ? Input extends []
        ? true
        : Input extends (infer I)[]
          ? [I] extends [P]
            ? true
            : false
          : true
      : true;
