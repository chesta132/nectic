import { ZodObject, ZodType, output as ZodOutput, input as ZodInput } from "zod";
import { NectRequest, NectResponse, Reply } from "../server";
import { PromiseOrValue } from "../shared.type";
import { AnyRouterResponse, AppRouterResponse, CORSOpt, PagesRouterResponse } from "./types";
import { NextRequest, NextResponse } from "next/server";
import { NextApiHandler } from "next";

// Defines ────────────────────────────────────────────────────────────────────

export type SupportedRouter = "app" | "pages";

// Contexts ────────────────────────────────────────────────────────────────────

export type HandlerContext<P extends Payload> = PagesHandlerContext<P> & {
  appContext?: Record<string, any>;
};
export type PagesHandlerContext<P extends Payload> = {
  reply: Reply;
  payload: ValidatedPayload<P>;
};
export type AppHandlerContext<P extends Payload> = Required<HandlerContext<P>>;

export type MiddlewareContext<P extends Payload> = HandlerContext<P> & {
  next: Next;
};
export type PagesMiddlewareContext<P extends Payload> = PagesHandlerContext<P> & {
  next: Next;
};
export type AppMiddlewareContext<P extends Payload> = AppHandlerContext<P> & {
  next: Next;
};

// Handlers ────────────────────────────────────────────────────────────────────

export type Handler<P extends Payload = Payload> = (
  req: NectRequest<RawPayload<P>["body"]>,
  res: NectResponse,
  ctx: HandlerContext<P>,
) => PromiseOrValue<AnyRouterResponse>;
export type PagesHandler<P extends Payload = Payload> = (
  req: NectRequest<RawPayload<P>["body"]>,
  res: NectResponse,
  ctx: HandlerContext<P>,
) => PromiseOrValue<PagesRouterResponse>;
export type AppHandler<P extends Payload = Payload> = (
  req: NectRequest<RawPayload<P>["body"]>,
  res: NectResponse,
  ctx: HandlerContext<P>,
) => PromiseOrValue<AppRouterResponse>;

// Middlewares ────────────────────────────────────────────────────────────────────

export type Next = () => PromiseOrValue<AnyRouterResponse>;
export type Middleware<P extends Payload = Payload> = (
  req: NectRequest<RawPayload<P>["body"]>,
  res: NectResponse,
  ctx: MiddlewareContext<P>,
) => PromiseOrValue<AnyRouterResponse>;
export type PagesMiddleware<P extends Payload = Payload> = (
  req: NectRequest<RawPayload<P>["body"]>,
  res: NectResponse,
  ctx: PagesMiddlewareContext<P>,
) => PromiseOrValue<PagesRouterResponse>;
export type AppMiddleware<P extends Payload = Payload> = (
  req: NectRequest<RawPayload<P>["body"]>,
  res: NectResponse,
  ctx: AppMiddlewareContext<P>,
) => PromiseOrValue<AppRouterResponse>;

// Funcs ────────────────────────────────────────────────────────────────────

export type Recover = (error: unknown, req: NectRequest, res: NectResponse) => PromiseOrValue<AnyRouterResponse>;
export type PageRecover = (error: unknown, req: NectRequest, res: NectResponse) => PromiseOrValue<PagesRouterResponse>;
export type AppRecover = (error: unknown, req: NectRequest, res: NectResponse) => PromiseOrValue<AppRouterResponse>;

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
};

export type IsAppRouter<T extends SupportedRouter> = T extends "app" ? true : false;
