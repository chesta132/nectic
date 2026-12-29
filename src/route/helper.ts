import { NectRequest, NectResponse } from "../server";
import { CORSObjOpt } from "./types";

export const setCors = (
  req: NectRequest,
  res: NectResponse,
  { availableMethods, allowCredentials = false, origin, allowHeaders }: { availableMethods: string[] } & CORSObjOpt,
) => {
  const headers = {
    "Access-Control-Allow-Origin": origin || req.headers.origin || "*",
    "Access-Control-Allow-Methods": availableMethods.join(", "),
    "Access-Control-Allow-Headers": allowHeaders?.join(", ") ?? req.getHeader("access-control-request-headers") ?? "",
    "Access-Control-Allow-Credentials": String(allowCredentials),
  };

  res.setHeaders(headers);
};
