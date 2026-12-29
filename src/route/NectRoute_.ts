import {
  AppHandler,
  AppMiddleware,
  CreateRouterOptions,
  Handler,
  HandlerContext,
  IsAppRouter,
  Middleware,
  MiddlewareContext,
  Next,
  NextAppApiHandler,
  NextPagesApiHandler,
  Options,
  PagesHandler,
  PagesMiddleware,
  Payload,
  RawPayload,
  Recover,
  Routes,
  SupportedRouter,
  ValidatedPayload,
} from "./types_";
import { createReply, NectRequest, nectResponse, NectResponse } from "../server";
import { CORSObjOpt, CORSOpt } from "./types";
import { setCors } from "./helper";
import { zodErrorToReplyError } from "../validator/formatZod";
import { isNextRequest, nectRequest } from "../server/NectRequest";
import { omit } from "../shared";
import { NectError } from "../error";
import { NextResponse } from "next/server";
import { PromiseOrValue } from "../shared.type";

type RouterHandlers<R extends SupportedRouter, P extends Payload> =
  IsAppRouter<R> extends true
    ? [...middleware: AppMiddleware<P>[], handler: AppHandler<P>]
    : [...middleware: PagesMiddleware<P>[], handler: PagesHandler<P>];

export class NectRoute<R extends SupportedRouter, P extends Payload = Payload> {
  private readonly ALL_METHOD = "ALL" as const;

  constructor(
    private _routerType: R,
    private _routes: Routes = {},
    private _payload: P = {} as P,
    private _middlewares: Middleware[] = [],
    private _options: Options = {},
    private _cors?: CORSOpt,
    private _recover?: Recover,
  ) {
    if (this._options.debugMode === undefined) {
      this._options.debugMode = process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test";
    }
  }

  setOptions(options: Options) {
    this._options = { ...this._options, ...options };
    return this;
  }

  setRecover(recover: Recover) {
    this._recover = recover;
    return this;
  }

  setCors(cors: CORSOpt) {
    this._cors = cors;
    return this;
  }

  validate<_P extends Payload>(payload: _P) {
    return new NectRoute(this._routerType, this._routes, payload, this._middlewares, this._options, this._cors, this._recover);
  }

  use(...middlewares: Middleware<P>[]) {
    this._middlewares.push(...(middlewares as Middleware[]));
  }

  post(...handlers: RouterHandlers<R, P>) {
    return this.route("POST", ...handlers);
  }

  get(...handlers: RouterHandlers<R, P>) {
    return this.route("GET", ...handlers);
  }

  patch(...handlers: RouterHandlers<R, P>) {
    return this.route("PATCH", ...handlers);
  }

  put(...handlers: RouterHandlers<R, P>) {
    return this.route("PUT", ...handlers);
  }

  delete(...handlers: RouterHandlers<R, P>) {
    return this.route("DELETE", ...handlers);
  }

  options(...handlers: RouterHandlers<R, P>) {
    return this.route("OPTIONS", ...handlers);
  }

  all(...handlers: RouterHandlers<R, P>) {
    return this.route(this.ALL_METHOD, ...handlers);
  }

  route(method: Uppercase<string>, ...handlers: RouterHandlers<R, P>) {
    if (this._routes[method]) throw new NectError(`Method ${method} already inserted`);
    this._routes[method] = {
      handler: handlers.pop() as Handler,
      middlewares: [...this._middlewares, ...handlers] as Middleware[],
      payload: this._payload,
    };
    return this.app();
  }

  page(): NextPagesApiHandler {
    return async (_req, _res) => {
      const req = nectRequest(_req);
      const res = nectResponse(_res);
      return await this.dispatch(req, res);
    };
  }

  private app(): NextAppApiHandler {
    return (_req, context) => {
      const req = nectRequest(_req);
      const res = nectResponse();
      return this.dispatch(req, res, context) as PromiseOrValue<NextResponse>;
    };
  }

  private async dispatch(req: NectRequest, res: NectResponse, appContext?: Record<string, any>) {
    const reply = this.createReply(req, res);
    const method = req.method as Uppercase<string>;
    const route = this._routes[method] || this._routes[this.ALL_METHOD];

    await this.handleCORS(req, res);

    if (method === "OPTIONS" && !this._routes["OPTIONS"]) return res.noContent();
    if (!route) {
      return reply.error({ code: "METHOD_NOT_ALLOWED", message: "Method Not Allowed" }).fail(405);
    }

    try {
      const { handler, middlewares = [], payload } = route;

      const validated = await this.handleValidator(req, { payload: payload as P | undefined, appContext });
      if ("code" in validated) {
        return reply
          .error(omit(validated, ["debug"]))
          .debug(validated.debug)
          .fail(400);
      }

      const context = this.createContext(req, res, { handler, middlewares, validated, appContext });
      return await Promise.resolve(context());
    } catch (err) {
      const { _recover: recover } = this;
      if (recover) return recover(err, req, res);
      if (err instanceof NectError) {
        return reply.error({ code: "UNHANDLED_ERROR", message: err.message }).debug(err).fail(500);
      }
      return reply.error({ code: "UNHANDLED_ERROR", message: "Unhandled error" }).debug(err).fail(500);
    }
  }

  private createReply(req: NectRequest, res: NectResponse) {
    const { debugMode, statusMap } = this._options;
    return createReply({ req, res, debugMode, statusMap });
  }

  private createContext(
    req: NectRequest,
    res: NectResponse,
    {
      handler,
      middlewares,
      validated,
      appContext,
    }: { handler: Handler<P>; middlewares: Middleware[]; validated: ValidatedPayload<P>; appContext?: Record<string, any> },
  ) {
    const reply = this.createReply(req, res);
    let i = 0;
    const next: Next = async () => {
      const middleware = middlewares[i++] as Middleware<P> | undefined;
      if (middleware) {
        const ctx: MiddlewareContext<P> = { reply, payload: validated, next };
        if (appContext) ctx.appContext = appContext;

        return await Promise.resolve(middleware(req as NectRequest<RawPayload<P>["body"]>, res, ctx));
      } else {
        const ctx: HandlerContext<P> = { payload: validated, reply };
        if (appContext) ctx.appContext = appContext;

        return await Promise.resolve(handler(req as NectRequest<RawPayload<P>["body"]>, res, ctx));
      }
    };

    return next;
  }

  private async handleCORS(req: NectRequest, res: NectResponse) {
    const { _cors: cors } = this;
    if (!cors) return;

    const requestOrigin = req.headers.origin;
    const isStatic = typeof cors === "string" || (typeof cors === "object" && !Array.isArray(cors) && !!cors.origin);
    if (!isStatic) res.setHeader("Vary", "Origin");

    let config: CORSObjOpt = {};
    if (typeof cors === "string") config = { origin: cors };
    else if (Array.isArray(cors)) {
      if (!cors.includes(requestOrigin)) return;
      config = { origin: requestOrigin };
    } else if (typeof cors === "function") {
      const result = await cors(requestOrigin);
      if (!result) return;
      if (result !== true) config = result;
    } else if (typeof cors === "object") config = cors;

    const availableMethods = Object.keys(this._routes).filter((method) => method !== this.ALL_METHOD);
    const requested = req.getHeader("access-control-request-method");
    if (this._routes[this.ALL_METHOD] && requested) availableMethods.push(requested);

    setCors(req, res, { availableMethods, ...config });
  }

  private async handleValidator(req: NectRequest, { payload, appContext }: { payload: P | undefined; appContext?: Record<string, any> }) {
    const validated = { body: undefined, param: {}, query: {} } as ValidatedPayload<P>;
    if (payload) {
      const { body, param, query } = payload;
      if (body) {
        const result = body.safeParse(await req.body());
        if (result.success) {
          validated.body = result.data as ValidatedPayload<P>["body"];
        } else return zodErrorToReplyError(result.error, "body");
      }

      if (param) {
        // app router
        if (isNextRequest(req.raw)) {
          const result = param.safeParse(await appContext!.params);
          if (result.success) {
            validated.param = result.data as ValidatedPayload<P>["param"];
          } else return zodErrorToReplyError(result.error, "param");
        }
        // pages router
        else {
          const result = param.safeParse(req.query);
          if (result.success) {
            validated.param = result.data as ValidatedPayload<P>["param"];
          } else return zodErrorToReplyError(result.error, "param");
        }
      }

      if (query) {
        const result = query.safeParse(req.query);
        if (result.success) {
          validated.query = result.data as ValidatedPayload<P>["query"];
        } else return zodErrorToReplyError(result.error, "query");
      }
    }
    return validated;
  }
}

export const createAppRouter = ({ cors, ...options }: CreateRouterOptions = {}) => {
  const router = new NectRoute("app");

  if (cors) router.setCors(cors);
  router.setOptions(options);

  return router;
};

export const createPagesRouter = ({ cors, ...options }: CreateRouterOptions = {}) => {
  const router = new NectRoute("pages");

  if (cors) router.setCors(cors);
  router.setOptions(options);

  return router;
};
