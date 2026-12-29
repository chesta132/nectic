import { createNectProxy } from "nectic/proxy";
import { NextResponse } from "next/server";

export const proxy = createNectProxy()
  .use(() => NextResponse.json({ blocked: true }, { status: 403 }), { matcher: /^\/blocked/ })
  .handle();
