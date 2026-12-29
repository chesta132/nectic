import { nectAction } from "nectic/actions";
import { greet } from "./actions";

export const dynamic = "force-dynamic";

export default async function Page() {
  const res = await nectAction(greet)();
  return <p>{String(res.data)}</p>;
}
