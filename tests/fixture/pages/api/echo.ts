import { createPagesRouter } from "nectic/route";

const router = createPagesRouter();
router.post(async (req, _res, { reply }) => reply.success(await req.body()).ok());

export default router.page();
