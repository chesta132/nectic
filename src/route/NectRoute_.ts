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
  NextPageApiHandler,
  Options,
  PageHandler,
  PageMiddleware,
  Payload,
  RawPayload,
  Recover,
  Routes,
  SupportedRouter,
  ValidatedPayload,
} from "./types_";
import { createReply, NectRequest, nectResponse, NectResponse } from "../server";
import { CORSOpt } from "./types";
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
    : [...middleware: PageMiddleware<P>[], handler: PageHandler<P>];

export class NectRoute<R extends SupportedRouter, P extends Payload = Payload> {
  private readonly ALL_METHOD = "ALL" as const;

  constructor(
    private _routerType: R,
    private _routes: Routes = {},
    private _payload: P = {} as P,
    private _middlewares: Middleware[] = [],
    private _options: Options = { debugMode: process.env.NODE_ENV === "development" || process.env.NODE_ENV === "test" },
    private _cors?: CORSOpt,
    private _recover?: Recover,
  ) {}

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
    this._routes["POST"] = {
      handler: handlers.pop() as Handler,
      middlewares: [...this._middlewares, ...handlers] as Middleware[],
      payload: this._payload,
    };
    return this.app();
  }

  get(...handlers: RouterHandlers<R, P>) {
    this._routes["GET"] = {
      handler: handlers.pop() as Handler,
      middlewares: [...this._middlewares, ...handlers] as Middleware[],
      payload: this._payload,
    };
    return this.app();
  }

  patch(...handlers: RouterHandlers<R, P>) {
    this._routes["PATCH"] = {
      handler: handlers.pop() as Handler,
      middlewares: [...this._middlewares, ...handlers] as Middleware[],
      payload: this._payload,
    };
    return this.app();
  }

  put(...handlers: RouterHandlers<R, P>) {
    this._routes["PUT"] = {
      handler: handlers.pop() as Handler,
      middlewares: [...this._middlewares, ...handlers] as Middleware[],
      payload: this._payload,
    };
    return this.app();
  }

  delete(...handlers: RouterHandlers<R, P>) {
    this._routes["DELETE"] = {
      handler: handlers.pop() as Handler,
      middlewares: [...this._middlewares, ...handlers] as Middleware[],
      payload: this._payload,
    };
    return this.app();
  }

  options(...handlers: RouterHandlers<R, P>) {
    this._routes["DELETE"] = {
      handler: handlers.pop() as Handler,
      middlewares: [...this._middlewares, ...handlers] as Middleware[],
      payload: this._payload,
    };
    return this.app();
  }

  all(...handlers: RouterHandlers<R, P>) {
    this._routes[this.ALL_METHOD] = {
      handler: handlers.pop() as Handler,
      middlewares: [...this._middlewares, ...handlers] as Middleware[],
      payload: this._payload,
    };
    return this.app();
  }

  route(method: Uppercase<string>, ...handlers: RouterHandlers<R, P>) {
    this._routes[method] = {
      handler: handlers.pop() as Handler,
      middlewares: [...this._middlewares, ...handlers] as Middleware[],
      payload: this._payload,
    };
    return this.app();
  }

  page(): NextPageApiHandler {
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

    if (!route) {
      if (method === "OPTIONS") return res.noContent();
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
    if (cors) {
      const availableMethods = Object.keys(this._routes).filter((method) => method !== this.ALL_METHOD);
      switch (typeof cors) {
        case "function":
          const result = await cors(req.headers.origin);
          if (result) setCors(req, res, { availableMethods, ...(result === true ? {} : result) });
          else setCors(req, res, { availableMethods, origin: "null" });
          break;
        case "string":
          setCors(req, res, { availableMethods, origin: cors });
          break;
        case "boolean": // true
          setCors(req, res, { availableMethods });
          break;
        case "object":
          if (Array.isArray(cors)) {
            setCors(req, res, { availableMethods, origin: cors.join(", ") });
          } else {
            setCors(req, res, { availableMethods, ...cors });
          }
          break;
        default:
          break;
      }
    }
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

export const createPageRouter = ({ cors, ...options }: CreateRouterOptions = {}) => {
  const router = new NectRoute("page");

  if (cors) router.setCors(cors);
  router.setOptions(options);

  return router;
};
