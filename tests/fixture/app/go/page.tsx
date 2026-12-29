import { nectAction } from "nectic/actions";
import { go } from "../actions";

export const dynamic = "force-dynamic";

export default async function Page() {
  await nectAction(go)();
  return <p>not redirected</p>;
}
