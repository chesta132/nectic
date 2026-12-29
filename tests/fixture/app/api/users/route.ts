import { createAppRouter } from "nectic/route";
import { z } from "zod";

export const POST = createAppRouter()
  .validate({ body: z.object({ name: z.string() }) })
  .post((_req, _res, { reply, validated }) => reply.success(validated.body).ok());
