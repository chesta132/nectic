import { ZodObject, ZodType, output as ZodOutput, input as ZodInput, ZodAny } from "zod";
import { NectRequest, NectResponse, NectSendResult, Reply } from "../server";
import { PromiseOrValue } from "../shared.type";
import { NextRequest, NextResponse } from "next/server";
import { NextApiHandler } from "next";

// Defines ────────────────────────────────────────────────────────────────────

export type SupportedRouter = "app" | "pages";

// Responses ────────────────────────────────────────────────────────────────────

export type AppRouterResponse = PromiseOrValue<NectSendResult | Response | void>;
export type PagesRouterResponse = PromiseOrValue<NectSendResult | Response | void>;
export type AnyRouterResponse = AppRouterResponse | PagesRouterResponse;

// Contexts ────────────────────────────────────────────────────────────────────

export type HandlerContext<P extends Payload, Res = any> = PagesHandlerContext<P, Res> & {
  appContext?: Record<string, any>;
};
export type PagesHandlerContext<P extends Payload, Res = any> = {
  reply: Reply<Res>;
  validated: ValidatedPayload<P>;
};
export type AppHandlerContext<P extends Payload, Res = any> = Required<HandlerContext<P, Res>>;

export type MiddlewareContext<P extends Payload, Res = any> = HandlerContext<P, Res> & {
  next: Next;
};
export type PagesMiddlewareContext<P extends Payload, Res = any> = PagesHandlerContext<P, Res> & {
  next: Next;
};
export type AppMiddlewareContext<P extends Payload, Res = any> = AppHandlerContext<P, Res> & {
  next: Next;
};

// Handlers ────────────────────────────────────────────────────────────────────

export type Handler<P extends Payload = DefaultPayload, Res = any> = (
  req: NectRequest<RawPayload<P>["body"]>,
  res: NectResponse<Res>,
  ctx: HandlerContext<P, Res>,
) => PromiseOrValue<AnyRouterResponse>;
export type PagesHandler<P extends Payload = DefaultPayload, Res = any> = (
  req: NectRequest<RawPayload<P>["body"]>,
  res: NectResponse<Res>,
  ctx: HandlerContext<P, Res>,
) => PromiseOrValue<PagesRouterResponse>;
export type AppHandler<P extends Payload = DefaultPayload, Res = any> = (
  req: NectRequest<RawPayload<P>["body"]>,
  res: NectResponse<Res>,
  ctx: HandlerContext<P, Res>,
) => PromiseOrValue<AppRouterResponse>;

// Middlewares ────────────────────────────────────────────────────────────────────

export type Next = () => PromiseOrValue<AnyRouterResponse>;
export type Middleware<P extends Payload = DefaultPayload, Res = any> = (
  req: NectRequest<RawPayload<P>["body"]>,
  res: NectResponse<Res>,
  ctx: MiddlewareContext<P, Res>,
) => PromiseOrValue<AnyRouterResponse>;
export type PagesMiddleware<P extends Payload = DefaultPayload, Res = any> = (
  req: NectRequest<RawPayload<P>["body"]>,
  res: NectResponse<Res>,
  ctx: PagesMiddlewareContext<P, Res>,
) => PromiseOrValue<PagesRouterResponse>;
export type AppMiddleware<P extends Payload = DefaultPayload, Res = any> = (
  req: NectRequest<RawPayload<P>["body"]>,
  res: NectResponse<Res>,
  ctx: AppMiddlewareContext<P, Res>,
) => PromiseOrValue<AppRouterResponse>;

// Funcs ────────────────────────────────────────────────────────────────────

export type Recover = (error: unknown, req: NectRequest, res: NectResponse) => PromiseOrValue<AnyRouterResponse>;

// Next ────────────────────────────────────────────────────────────────────

export type NextAppApiHandler = (req: NextRequest, context: Record<string, any>) => PromiseOrValue<NextResponse>;
export type NextPagesApiHandler = NextApiHandler;

// Other ────────────────────────────────────────────────────────────────────

export type Route = {
  handler: Handler;
  middlewares?: Middleware[];
  payload?: Payload;
};

/** METHOD: route */
export type Routes = Record<Uppercase<string>, Route>;

/** Zod schemas used to validate a request. */
export type Payload = {
  body?: ZodType;
  query?: ZodObject;
  param?: ZodObject;
};
export interface DefaultPayload extends Payload {
  body: ZodAny;
  query: ZodObject<any>;
  param: ZodObject<any>;
}

export type RawPayload<T extends Payload> = {
  [K in keyof T]: T[K] extends ZodType ? ZodInput<T[K]> : never;
};
export type ValidatedPayload<T extends Payload> = {
  [K in keyof T]: T[K] extends ZodType ? ZodOutput<T[K]> : never;
};

export type Options = {
  /** Includes debug info in error responses. */
  debugMode?: boolean;
  /** Maps error codes to HTTP statuses, used when `fail()` gets no status. */
  statusMap?: { code: string[]; status: number }[];
};
export type CreateRouterOptions = Options & {
  /** `true` reflects any origin. Don't combine it with `allowCredentials`. */
  cors?: CORSOpt;
  recover?: Recover;
};

export type IsAppRouter<T extends SupportedRouter> = T extends "app" ? true : false;

// CORS ────────────────────────────────────────────────────────────────────

/**
 * Function to control CORS on a per-origin basis.
 * Called on every request with the `Origin` header value as the argument.
 * The value is `undefined` at runtime when the request has no `Origin` header.
 *
 * @returns A boolean or CORS config object — can be async
 */
export type CORSFunc = (origin: string) => boolean | CORSObjOpt | Promise<CORSObjOpt | boolean>;

/**
 * CORS config in object form.
 * Used as the return type of CORSFunc or as a direct value in CORSOpt.
 */
export type CORSObjOpt = {
  /** Allow credentials (cookies, Authorization header, etc.) */
  allowCredentials?: boolean;
  /** `Access-Control-Allow-Origin` value. Defaults to the request origin, or `*` */
  origin?: string;
  /** `Access-Control-Allow-Headers` value. Defaults to the requested headers */
  allowHeaders?: string[];
};

/**
 * All accepted forms of CORS configuration in NectRoute.
 *
 * - `true` → allow all origins (reflects the request origin)
 * - `string` → allow a specific origin
 * - `string[]` → allow multiple specific origins
 * - `CORSFunc` → dynamic per-request evaluation
 * - `CORSObjOpt` → static object config
 */
export type CORSOpt = boolean | string | CORSFunc | CORSObjOpt | string[];
