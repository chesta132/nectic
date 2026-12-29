import { createAppRouter } from "nectic/route";
import { z } from "zod";

export const POST = createAppRouter()
  .validate({ body: z.object({ name: z.string() }) })
  .post((_req, _res, { reply, payload }) => reply.success(payload.body).ok());
