import { createPagesRouter } from "nectic/route";
import z from "zod";

const router = createPagesRouter();
router.validate({ body: z.object({ notExist: z.number() }) }); // shouldn't triggered
router.post(async (req, _res, { reply }) => reply.success(await req.body()).ok());

export default router.page();
